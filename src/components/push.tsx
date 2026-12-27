"use client";
import { Bell, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { messageOf, post } from "@/lib/client";
import { Button, Card, Notice } from "./ui";
import { Spinner } from "./uploads";

type State = "memuat" | "tidak_ada" | "ios" | "ditolak" | "mati" | "nyala";
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (supported() ? (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null : null);
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** iPhone dan iPad hanya mengizinkan notifikasi untuk web yang sudah ditambahkan ke Layar Utama. */
const needsInstall = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const register = (sub: PushSubscription, staff: boolean, first: boolean) => {
  const { endpoint, keys } = sub.toJSON();
  return post<{ count: number }>("/api/notifikasi", { active: true, staff, first, endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
};
/** Lepas perangkat ini dari akun bendahara atau dari pengajuan pemohon, misalnya saat keluar. */
export async function releasePush(staff: boolean) {
  const sub = await current().catch(() => null);
  if (sub) await post("/api/notifikasi", { active: false, staff, endpoint: sub.endpoint }, 5000).catch(() => null);
}

/** `quiet`: hanya tampil selama belum dinyalakan, untuk Beranda bendahara. */
export function PushCard({ publicKey, staff = false, quiet = false }: { publicKey: string | null; staff?: boolean; quiet?: boolean }) {
  const [state, setState] = useState<State>("memuat");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!publicKey) return;
    let stop = false;
    void (async () => {
      const sub = await current().catch(() => null);
      // Perangkat yang sudah nyala didaftarkan ulang, supaya pengajuan yang baru dikirim ikut dipantau.
      if (sub && Notification.permission === "granted") await register(sub, staff, false).catch(() => null);
      if (stop) return;
      setState(!supported() ? (needsInstall() ? "ios" : "tidak_ada") : Notification.permission === "denied" ? "ditolak" : sub && Notification.permission === "granted" ? "nyala" : "mati");
    })();
    return () => { stop = true; };
  }, [publicKey, staff]);

  const run = async (fn: () => Promise<State>) => { setBusy(true); setProblem(""); try { setState(await fn()); } catch (e) { setProblem(e instanceof DOMException ? "Browser menolak menyalakan notifikasi. Coba lagi, atau pakai Chrome." : messageOf(e)); } finally { setBusy(false); } };
  const on = () => run(async () => {
    // Izin diminta paling dulu: Safari menolak bila sudah ada jeda setelah tombol ditekan.
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return answer === "denied" ? "ditolak" : "mati";
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    const { pushManager } = await navigator.serviceWorker.ready;
    const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey!) });
    try { await register(sub, staff, true); } catch (e) { await sub.unsubscribe(); throw e; }
    return "nyala";
  });
  const off = () => run(async () => {
    const sub = await current();
    if (sub) { await post("/api/notifikasi", { active: false, endpoint: sub.endpoint }); await sub.unsubscribe(); }
    return "mati";
  });

  if (!publicKey || state === "memuat" || state === "tidak_ada" || (quiet && state === "nyala")) return null;
  return (
    <Card title={<span className="flex items-center gap-2">{state === "nyala" ? <BellRing size={20} aria-hidden /> : <Bell size={20} aria-hidden />}Notifikasi di perangkat ini</span>}>
      <div className="space-y-3 text-sm">
        {state === "ios" ? <>
          <p>Di iPhone dan iPad, tambahkan web ini ke Layar Utama dulu: tekan <strong>Bagikan</strong>, pilih <strong>Tambah ke Layar Utama</strong>, lalu buka dari ikonnya.</p>
          <p className="text-body">{staff ? "Masuk sekali lagi di sana, lalu nyalakan notifikasinya." : "Ajukan pembelian berikutnya dari ikon itu supaya kamu dikabari. Pengajuan yang ini tetap bisa dilihat di Cek Status."}</p>
        </> : state === "ditolak" ? <p>Notifikasi untuk web ini diblokir. Buka pengaturan situs di browsermu, izinkan notifikasi, lalu muat ulang halaman.</p>
          : state === "nyala" ? <><p>{staff ? "Sudah nyala. Kamu dikabari saat ada pengajuan yang menunggumu." : "Sudah nyala. Kamu dikabari begitu pengajuanmu diputuskan atau dibayar."}</p><Button variant="garis" disabled={busy} onClick={off}>{busy && <Spinner />}Matikan</Button></>
          : <><p>{staff ? "Kamu dikabari saat ada pengajuan yang menunggumu, tanpa perlu membuka web ini." : "Kamu dikabari begitu pengajuanmu disetujui, perlu diperbaiki, atau dibayar."}</p><Button variant={staff ? "garis" : "utama"} disabled={busy} onClick={on}>{busy ? <Spinner /> : <Bell size={18} aria-hidden />}Nyalakan notifikasi</Button></>}
        {problem && <Notice tone="buruk" live>{problem}</Notice>}
      </div>
    </Card>
  );
}
