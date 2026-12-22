import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { exchangeToken } from "@/server/google/api";
import { redirectUri, saveConnection } from "@/server/google/connection";
import { getStaff } from "@/server/staff";
import { serviceClient } from "@/server/supabase";

const back = (hasil: string) => NextResponse.redirect(new URL(`/bendahara/integrasi?hasil=${hasil}`, env().APP_URL));
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const jar = await cookies();
  const state = jar.get("apf_oauth")?.value;
  jar.delete({ name: "apf_oauth", path: "/api/google" });
  const staff = await getStaff();
  if (!staff?.permissions.includes("konfigurasi")) return back("ditolak");
  const code = q.get("code");
  if (!code || !state || !safeEqual(state, q.get("state") ?? "")) return back("dibatalkan");
  try {
    const t = await exchangeToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), client_id: env().GOOGLE_CLIENT_ID ?? "", client_secret: env().GOOGLE_CLIENT_SECRET ?? "" });
    if (!t.refresh_token || !t.id_token) return back("tanpa-izin");
    // id_token diterima langsung dari Google lewat TLS, jadi klaimnya cukup dibaca.
    const claims = JSON.parse(Buffer.from(t.id_token.split(".")[1]!, "base64url").toString()) as { email?: string };
    const expected = env().GOOGLE_EXPECTED_EMAIL?.toLowerCase();
    if (!claims.email || (expected && claims.email.toLowerCase() !== expected)) return back("akun-salah");
    await saveConnection(t.refresh_token, t.scope ?? "", claims.email);
    await serviceClient().rpc("log_event", { p_action: "GOOGLE_DIHUBUNGKAN", p_entity: "pengaturan", p_id: "google", p_actor: staff.id });
    return back("terhubung");
  } catch { return back("gagal"); }
}
