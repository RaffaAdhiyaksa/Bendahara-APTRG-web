import { hmac } from "@/server/crypto";
import { loginSchema } from "@/lib/schema";
import { AppError, clientKey, mutation, must, rateLimit } from "@/server/http";
import { serviceClient, sessionClient } from "@/server/supabase";

export const POST = mutation(async (raw, req) => {
  const { username, password } = loginSchema.parse(raw);
  const who = hmac("username", username.toLowerCase()).toString("base64url").slice(0, 22);
  const ip = clientKey(req);
  await rateLimit("masuk-ip", ip, 60, 900);
  await rateLimit("masuk-akun-ip", `${who}:${ip}`, 10, 900);
  // Longgar untuk satu akun dari semua alamat, supaya orang iseng tidak bisa mengunci akun bendahara.
  await rateLimit("masuk-akun", who, 100, 900);
  const admin = serviceClient();
  const email = await must(admin.rpc("login_email", { p_username: username }));
  // Username tidak dikenal tetap melewati pemeriksaan password, agar waktu responsnya serupa.
  const { data, error } = await (await sessionClient()).auth.signInWithPassword({ email: email ?? `${who.toLowerCase().replace(/[^a-z0-9]/g, "x")}@tidak-ada.invalid`, password });
  if (error || !data.user) {
    if (error && error.status && error.status >= 500) throw new AppError("GAGAL", "Layanan login sedang bermasalah. Coba lagi.", 502);
    throw new AppError("LOGIN_GAGAL", "Username atau password salah.", 401);
  }
  await admin.rpc("log_event", { p_action: "MASUK", p_entity: "akun", p_id: data.user.id, p_actor: data.user.id });
  return { ok: true };
});
