import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hmac } from "./crypto";
import { serviceClient } from "./supabase";

export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}
/** Dibedakan dari SESI_BERAKHIR (sesi unggah), karena jalan keluarnya masuk lagi, bukan mengunggah ulang. */
export const signedOut = () => new AppError("BELUM_MASUK", "Sesi masukmu sudah berakhir. Masuk lagi di tab baru, lalu ulangi di sini. Isianmu tidak hilang.", 401);
const STATUS: Record<string, number> = {
  TIDAK_BERWENANG: 403, BUTUH_MFA: 403, TIDAK_DITEMUKAN: 404, STATUS_BERUBAH: 409, SEDANG_DIPROSES: 409, IDEMPOTENSI_BEDA: 409,
  MUNGKIN_GANDA: 409, NOTA_GANDA: 409, BUKAN_REVISI: 409, SESI_BERAKHIR: 401,
};

/** Ubah galat Postgres menjadi pesan aman. Rincian teknis hanya masuk log server, tanpa isi data. */
export function fromDb(error: { message: string; code?: string }): AppError {
  const m = /^([A-Z_]+)\|(.+)$/s.exec(error.message);
  if (m) return new AppError(m[1]!, m[2]!, STATUS[m[1]!] ?? 400);
  if (error.code === "PGRST301") return signedOut();
  if (error.code === "42501") return new AppError("TIDAK_BERWENANG", "Akun kamu tidak punya hak untuk tindakan ini.", 403);
  console.error("[db]", error.code ?? "tanpa-kode");
  if (error.code?.startsWith("23") || error.code?.startsWith("22")) return new AppError("ISIAN_TIDAK_SAH", "Ada isian yang tidak sah. Periksa lagi datanya.");
  return new AppError("GAGAL", "Sistem sedang bermasalah. Coba lagi sebentar.", 500);
}
/** Hasil RPC, atau AppError bila gagal. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error) throw fromDb(error);
  return data as NonNullable<T>;
}

export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === req.headers.get("host");
}

type Ctx = { params: Promise<Record<string, string>> };
/** Bungkus mutasi: tolak lintas asal (CSRF), wajib JSON, dan rapikan galat. */
export function mutation(fn: (body: unknown, req: Request, ctx: Ctx) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx) => {
    try {
      if (!sameOrigin(req)) throw new AppError("ASAL_DITOLAK", "Permintaan ditolak. Muat ulang halaman.", 403);
      if (!req.headers.get("content-type")?.startsWith("application/json")) throw new AppError("ISIAN_TIDAK_SAH", "Format permintaan salah.", 415);
      const raw = await req.text();
      if (raw.length > 1_500_000) throw new AppError("ISIAN_TIDAK_SAH", "Data terlalu besar.", 413);
      let body: unknown;
      try { body = JSON.parse(raw); } catch { throw new AppError("ISIAN_TIDAK_SAH", "Format permintaan salah."); }
      return NextResponse.json((await fn(body, req, ctx)) ?? { ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (e) { return failure(e); }
  };
}
export function failure(e: unknown) {
  if (e instanceof z.ZodError) {
    return NextResponse.json({ code: "ISIAN_TIDAK_SAH", message: e.issues[0]?.message ?? "Isian belum lengkap.", fields: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  }
  if (e instanceof AppError) return NextResponse.json({ code: e.code, message: e.message }, { status: e.status });
  console.error("[galat]", e instanceof Error ? `${e.name}: ${e.message}` : "tidak dikenal");
  return NextResponse.json({ code: "GAGAL", message: "Sistem sedang bermasalah. Coba lagi sebentar." }, { status: 500 });
}

export function clientKey(req: Request) {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "lokal";
  return hmac("ip", ip).toString("base64url").slice(0, 22);
}
/** Batas per alamat sengaja longgar: satu Wi-Fi kampus atau operator seluler memakai satu alamat untuk banyak orang. */
export async function rateLimit(name: string, key: string, limit: number, windowSeconds: number, message = "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.") {
  const ok = await must(serviceClient().rpc("hit_rate", { p_key: `${name}:${key}`, p_limit: limit, p_window: windowSeconds }));
  if (!ok) throw new AppError("TERLALU_SERING", message, 429);
}
