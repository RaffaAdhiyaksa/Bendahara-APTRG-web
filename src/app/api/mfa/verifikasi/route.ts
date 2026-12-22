import { z } from "zod";
import { AppError, mutation, rateLimit } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

const body = z.object({ code: z.string().regex(/^\d{6}$/, "Kode terdiri dari 6 angka."), factor_id: z.uuid().optional() });
export const POST = mutation(async (raw) => {
  const staff = await requireStaff();
  await rateLimit("mfa", staff.id, 10, 600);
  const b = body.parse(raw);
  const db = await sessionClient();
  const factorId = b.factor_id ?? (await db.auth.mfa.listFactors()).data?.totp[0]?.id;
  if (!factorId) throw new AppError("TIDAK_DITEMUKAN", "MFA belum didaftarkan.", 404);
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code: b.code });
  if (error) throw new AppError("KODE_SALAH", "Kode salah atau sudah kedaluwarsa.", 401);
  await serviceClient().rpc("log_event", { p_action: b.factor_id ? "MFA_DIDAFTARKAN" : "MFA_VERIFIKASI", p_entity: "akun", p_id: staff.id, p_actor: staff.id });
});
