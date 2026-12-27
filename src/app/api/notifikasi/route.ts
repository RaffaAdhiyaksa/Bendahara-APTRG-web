import { pushSchema } from "@/lib/schema";
import { deviceClaims } from "@/server/device";
import { AppError, clientKey, mutation, must, rateLimit } from "@/server/http";
import { pushKey, send } from "@/server/push";
import { requireTreasurer } from "@/server/staff";
import { serviceClient } from "@/server/supabase";

/** Daftarkan atau lepaskan perangkat ini. Bendahara memakai sesi masuknya, pemohon memakai pengajuan yang diingat perangkatnya. */
export const POST = mutation(async (raw, req) => {
  await rateLimit("notifikasi", clientKey(req), 300, 3600);
  const s = pushSchema.parse(raw), db = serviceClient();
  if (!s.active) {
    // Alamat langganan hanya diketahui perangkatnya sendiri, jadi cukup untuk melepasnya.
    const mine = db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
    await must(s.staff === undefined ? mine : mine.not(s.staff ? "user_id" : "transaction_id", "is", null));
    return;
  }
  if (!pushKey()) throw new AppError("BELUM_SIAP", "Notifikasi belum disiapkan di server.", 503);
  const { endpoint, p256dh, auth } = s, user = s.staff ? (await requireTreasurer()).id : null;
  const count = await must(db.rpc("save_push", { p_sub: { endpoint, p256dh, auth }, p_user: user, p_mine: user ? [] : await deviceClaims() }));
  if (s.first && count) await send([{ endpoint, p256dh, auth }], { title: "Notifikasi sudah nyala", body: user ? "Kamu dikabari saat ada pengajuan yang menunggumu." : "Kamu dikabari begitu pengajuanmu diputuskan atau dibayar.", url: user ? "/bendahara" : "/status", tag: "nyala" });
  return { count };
});
