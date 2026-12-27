import "server-only";
import { cookies } from "next/headers";
import { isDirect, type SavedProfile, type Status } from "@/lib/domain";
import { TRACK_LINK } from "@/lib/schema";
import { trackingHash } from "./crypto";
import { secureCookies } from "./env";
import { AppError, must } from "./http";
import { serviceClient } from "./supabase";

/**
 * Perangkat mengingat pengajuannya sendiri lewat cookie HttpOnly berisi "KODE.TOKEN", terbaru di depan.
 * JavaScript halaman tidak bisa membacanya, dan rekening maupun foto tidak pernah ikut disimpan.
 */
const COOKIE = "apf_perangkat", MAX = 20, DAYS = 180;
type Entry = { code: string; token: string };
async function entries(): Promise<Entry[]> {
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  return raw.split("~").filter((e) => TRACK_LINK.test(e)).slice(0, MAX).map((e) => { const [code, token] = e.split(".") as [string, string]; return { code, token }; });
}
export async function remember(code: string, token: string) {
  const list = [{ code, token }, ...(await entries()).filter((e) => e.code !== code)].slice(0, MAX);
  (await cookies()).set(COOKIE, list.map((e) => `${e.code}.${e.token}`).join("~"), { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: DAYS * 86_400 });
}
export const forgetDevice = async () => { (await cookies()).delete(COOKIE); };

/** Sidik jari token untuk kode yang diingat perangkat ini. Kode milik orang lain ditolak. */
export async function deviceHash(code: string): Promise<string> {
  const found = (await entries()).find((e) => e.code === code);
  if (!found) throw new AppError("TIDAK_DITEMUKAN", "Pengajuan ini tidak tersimpan di perangkat ini. Buka lagi lewat link statusnya.", 404);
  return trackingHash(found.token);
}
/** Kode dan sidik jari token semua pengajuan yang diingat perangkat ini, untuk dicocokkan database. */
export const deviceClaims = async () => (await entries()).map((e) => ({ code: e.code, hash: trackingHash(e.token) }));
export async function deviceStatuses(): Promise<Status[]> {
  const p = await deviceClaims();
  return p.length ? must(serviceClient().rpc("track_many", { p })) : [];
}
type Profile = { code: string; buyer_name: string; contact_wa: string | null; team_ids: string[] | null; bank: string | null; name: string | null; last4: string | null; cipher: string | null };
export async function profileOf(code: string): Promise<Profile> {
  const p: Profile | null = await must(serviceClient().rpc("guest_profile", { p_code: code, p_hash: await deviceHash(code) }));
  if (!p) throw new AppError("TIDAK_DITEMUKAN", "Data lama tidak ditemukan. Isi nomor rekeningnya.", 404);
  return p;
}
/** Isian awal dari reimburse terbaru, karena pembelian langsung tidak punya rekening. Nomor rekening penuh tidak pernah dikirim ke browser. */
export async function savedProfile(): Promise<SavedProfile | null> {
  const list = await entries(), last = list.find((e) => !isDirect(e.code)) ?? list[0];
  if (!last) return null;
  const p = await profileOf(last.code).catch(() => null);
  return p && { code: p.code, buyer_name: p.buyer_name, contact_wa: p.contact_wa, team_ids: p.team_ids ?? [], account: p.bank && p.name && p.last4 ? { bank: p.bank, name: p.name, last4: p.last4 } : null };
}
