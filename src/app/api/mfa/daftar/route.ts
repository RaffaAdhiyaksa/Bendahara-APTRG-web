import { AppError, mutation } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const POST = mutation(async () => {
  const staff = await requireStaff();
  if (staff.mfa !== "tidak_ada") throw new AppError("STATUS_BERUBAH", "MFA sudah aktif di akun ini.", 409);
  const db = await sessionClient();
  const { data: old } = await db.auth.mfa.listFactors();
  for (const f of old?.all ?? []) if (f.status === "unverified") await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({ factorType: "totp", issuer: "APTRG Finance", friendlyName: "Autentikator" });
  if (error) throw new AppError("GAGAL", "Pendaftaran MFA gagal. Coba lagi.", 502);
  return { factor_id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
});
