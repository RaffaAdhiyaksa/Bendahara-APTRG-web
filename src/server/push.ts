import "server-only";
import { sendNotification } from "web-push";
import { memberPush, type Push, staffPush } from "@/lib/domain";
import { env } from "./env";
import { serviceClient } from "./supabase";

export type Target = { id?: number; endpoint: string; p256dh: string; auth: string };
type Targets = Parameters<typeof staffPush>[0] & { version: number; staff: Target[]; member: Target[] };

/** Kunci publik untuk browser, atau null bila notifikasi belum disiapkan di server. */
export const pushKey = () => (env().VAPID_PUBLIC_KEY && env().VAPID_PRIVATE_KEY ? env().VAPID_PUBLIC_KEY! : null);

export async function send(targets: Target[], message: Push & { tag: string }) {
  const publicKey = pushKey(), app = env().APP_URL;
  if (!publicKey || !targets.length) return;
  const gone: number[] = [];
  await Promise.all(targets.map(async (t) => {
    try {
      await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify(message), {
        vapidDetails: { subject: app.startsWith("https://") ? app : "mailto:lokal@contoh.test", publicKey, privateKey: env().VAPID_PRIVATE_KEY! }, TTL: 3 * 86_400, urgency: "high", timeout: 8000,
      });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // Langganan yang sudah dicabut di perangkatnya tidak akan hidup lagi.
      if (status === 404 || status === 410) { if (t.id) gone.push(t.id); } else console.error("[notifikasi]", status ?? "tanpa jawaban");
    }
  }));
  if (gone.length) await serviceClient().from("push_subscriptions").delete().in("id", gone);
}

/** Kabari yang berkepentingan sesuai keadaan pengajuan sekarang. Dipanggil lewat after(), jadi kegagalannya tidak pernah menggagalkan tindakannya. */
export async function notify(transactionId: string, actor?: string) {
  if (!pushKey()) return;
  try {
    const { data, error } = await serviceClient().rpc("push_targets", { p_tx: transactionId, p_actor: actor ?? null }) as { data: Targets | null; error: unknown };
    if (error || !data) return;
    // Tag yang sama menimpa notifikasi lama, jadi kiriman ulang setelah timeout tidak berbunyi dua kali.
    const tag = `${data.code}-${data.version}-${data.review_status}-${data.payment_status}`, staff = staffPush(data), member = memberPush(data);
    await Promise.all([staff && send(data.staff, { ...staff, tag }), member && send(data.member, { ...member, tag })]);
  } catch (e) { console.error("[notifikasi]", e instanceof Error ? e.name : "gagal"); }
}
