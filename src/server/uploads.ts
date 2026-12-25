import "server-only";
import { cookies } from "next/headers";
import sharp from "sharp";
import type { z } from "zod";
import { fitScale, MAX_FILE_BYTES, MAX_PDF_BYTES, type Mime, STORAGE_LIMIT, type StorageUsage } from "@/lib/domain";
import type { uploadStartSchema } from "@/lib/schema";
import { md5, randomToken, sha256 } from "./crypto";
import { secureCookies } from "./env";
import { AppError, must } from "./http";
import { requireTreasurer } from "./staff";
import { serviceClient } from "./supabase";

export type Scope = "baru" | "revisi" | "staf";
const COOKIE: Record<Scope, string> = { baru: "apf_unggah", revisi: "apf_revisi", staf: "apf_unggah_staf" };
const HOURS: Record<Scope, number> = { baru: 6, revisi: 2, staf: 6 };
export type Session = { id: string; transaction_id: string | null; created_by: string | null };

export async function setSessionCookie(scope: Scope, token: string) {
  (await cookies()).set(COOKIE[scope], token, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: HOURS[scope] * 3600 });
}
export async function findSession(scope: Scope): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE[scope])?.value;
  if (!token) return null;
  const { data: s } = await serviceClient().from("upload_sessions").select("id, transaction_id, created_by, expires_at").eq("token_hash", sha256(token)).maybeSingle();
  if (!s || new Date(s.expires_at) < new Date() || (scope === "revisi") !== (s.transaction_id !== null)) return null;
  if (scope === "staf" ? s.created_by !== (await requireTreasurer()).id : s.created_by !== null) return null;
  return s;
}
export async function requireSession(scope: Scope): Promise<Session> {
  const s = await findSession(scope);
  if (!s) throw new AppError("SESI_BERAKHIR", scope === "revisi" ? "Sesi revisi berakhir. Buka lagi dari Cek Status." : "Sesi unggah berakhir. Unggah ulang berkasnya.", 401);
  return s;
}
async function ensureSession(scope: Scope): Promise<Session> {
  const found = await findSession(scope);
  if (found) return found;
  if (scope === "revisi") return requireSession(scope);
  const token = randomToken();
  const row = await must(serviceClient().from("upload_sessions").insert({
    token_hash: sha256(token), created_by: scope === "staf" ? (await requireTreasurer()).id : null,
    expires_at: new Date(Date.now() + HOURS[scope] * 3600_000).toISOString(),
  }).select("id, transaction_id, created_by").single());
  await setSessionCookie(scope, token);
  return row;
}

export async function startUpload(scope: Scope, input: z.infer<typeof uploadStartSchema>) {
  const db = serviceClient();
  // Sisa 5% disimpan untuk bendahara. Kalau jatahnya sampai terlampaui, seluruh web bisa ikut dibatasi penyedia.
  const usage: StorageUsage = await must(db.rpc("storage_usage"));
  if (scope !== "staf" && usage.bytes > STORAGE_LIMIT * 0.95) throw new AppError("PENYIMPANAN_PENUH", "Penyimpanan bukti sedang penuh. Kabari bendahara, lalu coba lagi nanti.", 507);
  const session = await ensureSession(scope);
  // Yang sudah terlampir tidak dihitung, supaya bendahara yang mencatat banyak transaksi seharian tidak mentok.
  const { count } = await db.from("files").select("id", { count: "exact", head: true }).eq("upload_session_id", session.id).is("transaction_id", null);
  if ((count ?? 0) >= 70) throw new AppError("TERLALU_SERING", "Terlalu banyak berkas yang belum dikirim. Hapus yang tidak dipakai, lalu coba lagi.", 429);
  const id = crypto.randomUUID();
  const path = `${session.id}/${id}`;
  await must(db.from("files").insert({ id, upload_session_id: session.id, kind: input.kind, storage_path: path, original_name: input.name, mime: input.mime, size_bytes: input.size }).select("id"));
  const { data, error } = await db.storage.from("bukti").createSignedUploadUrl(path);
  if (error) throw new AppError("GAGAL", "Penyimpanan sedang bermasalah. Coba lagi.", 502);
  return { file_id: id, upload_url: data.signedUrl };
}

/** Kenali format dari isi berkas, bukan dari nama atau header kiriman. */
export function sniff(b: Buffer): Mime | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b.toString("latin1", 0, 5) === "%PDF-" && b.subarray(-2048).includes("%%EOF")) return "application/pdf";
  return null;
}
async function contentMatches(b: Buffer, mime: string) {
  if (sniff(b) !== mime) return false;
  if (mime === "application/pdf") return true;
  try {
    const m = await sharp(b, { limitInputPixels: 60_000_000, failOn: "error" }).metadata();
    await sharp(b, { limitInputPixels: 60_000_000 }).resize(16).toBuffer();
    return !!m.width && !!m.height && `image/${m.format}` === mime;
  } catch { return false; }
}

/** Versi hemat untuk disimpan: WebP, sisi panjang sekitar 2.000 px, tulisan kecil di nota tetap terbaca. `null` bila tidak lebih kecil. */
export async function shrink(body: Buffer): Promise<Buffer | null> {
  try {
    const img = sharp(body, { limitInputPixels: 60_000_000 }), { width, height } = await img.metadata();
    const side = Math.round(Math.max(width, height) * fitScale(width, height, 2000, 1100));
    const small = await img.rotate().resize(side, side, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).webp({ quality: 70 }).toBuffer();
    return small.length < body.length ? small : null;
  } catch { return null; }
}

export async function finishUpload(scope: Scope, fileId: string) {
  const db = serviceClient();
  const session = await requireSession(scope);
  const { data: f } = await db.from("files").select("id, status, mime, storage_path").eq("id", fileId).eq("upload_session_id", session.id).maybeSingle();
  if (!f) throw new AppError("BERKAS_TIDAK_SAH", "Berkas tidak ditemukan di sesi ini.", 404);
  if (f.status !== "MENUNGGU") return { file_id: f.id };
  const { data: blob, error } = await db.storage.from("bukti").download(f.storage_path);
  if (error || !blob) throw new AppError("BERKAS_BELUM_SAMPAI", "Berkas belum sampai. Coba unggah lagi.", 409);
  const body = Buffer.from(await blob.arrayBuffer());
  if (body.length > (f.mime === "application/pdf" ? MAX_PDF_BYTES : MAX_FILE_BYTES) || !(await contentMatches(body, f.mime))) {
    await db.storage.from("bukti").remove([f.storage_path]);
    await db.from("files").delete().eq("id", f.id).eq("status", "MENUNGGU");
    throw new AppError("BERKAS_TIDAK_SAH", "Isi berkas rusak atau bukan JPG, PNG, WebP, atau PDF.");
  }
  // Versi kecil ditulis ke alamat baru. Bila langkah mana pun gagal, kiriman aslinya masih utuh dan bisa diperiksa ulang.
  const small = f.mime === "application/pdf" ? null : await shrink(body);
  let stored = { storage_path: f.storage_path as string, mime: f.mime as string }, kept: Buffer = body;
  if (small) {
    const path = `${f.storage_path}.webp`;
    const { error: e } = await db.storage.from("bukti").upload(path, small, { contentType: "image/webp", upsert: true });
    if (!e) { stored = { storage_path: path, mime: "image/webp" }; kept = small; }
  }
  // sha256 dari kiriman asli untuk mengenali nota yang sama; md5 dari yang disimpan untuk mencocokkan salinan Drive dan cadangan.
  await must(db.from("files").update({ ...stored, status: "TERVERIFIKASI", md5: md5(kept), sha256: sha256(body), size_bytes: kept.length }).eq("id", f.id).eq("status", "MENUNGGU").select("id"));
  if (stored.storage_path !== f.storage_path) await db.storage.from("bukti").remove([f.storage_path]);
  return { file_id: f.id };
}

export async function removeUpload(scope: Scope, fileId: string) {
  const db = serviceClient();
  const session = await requireSession(scope);
  const { data } = await db.from("files").delete().eq("id", fileId).eq("upload_session_id", session.id).is("transaction_id", null).select("storage_path");
  if (data?.length) await db.storage.from("bukti").remove(data.map((d) => d.storage_path));
}
