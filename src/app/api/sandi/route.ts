import { z } from "zod";
import { passwordSchema } from "@/lib/schema";
import { AppError, clientKey, mutation, rateLimit } from "@/server/http";
import { serviceClient, sessionClient } from "@/server/supabase";

const body = z.object({ token_hash: z.string().min(10).max(200), type: z.enum(["invite", "recovery"]), password: passwordSchema });
/** Tautan undangan atau pemulihan: sekali pakai, lalu pemilik akun menentukan password sendiri. */
export const POST = mutation(async (raw, req) => {
  await rateLimit("sandi", clientKey(req), 10, 900);
  const b = body.parse(raw);
  const db = await sessionClient();
  const { data, error } = await db.auth.verifyOtp({ token_hash: b.token_hash, type: b.type });
  if (error || !data.user) throw new AppError("TAUTAN_KEDALUWARSA", "Tautan sudah dipakai atau kedaluwarsa. Minta tautan baru.", 410);
  // Lewat admin karena updateUser menolak akun ber-MFA sebelum kodenya diisi. Semua sesi lama ikut putus, dan MFA tetap diminta untuk tindakan sensitif.
  const { error: e } = await serviceClient().auth.admin.updateUserById(data.user.id, { password: b.password });
  if (e) throw new AppError("ISIAN_TIDAK_SAH", "Password ditolak. Coba password lain, lalu minta tautan baru bila gagal lagi.");
  await db.auth.signInWithPassword({ email: data.user.email!, password: b.password });
});
