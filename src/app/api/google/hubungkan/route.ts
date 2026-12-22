import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { randomToken } from "@/server/crypto";
import { env, secureCookies } from "@/server/env";
import { SCOPE_BASE, SCOPE_MASTERAN } from "@/server/google/api";
import { googleConfigured, redirectUri } from "@/server/google/connection";
import { AppError, failure } from "@/server/http";
import { requireStaff } from "@/server/staff";

export async function GET(req: Request) {
  try {
    const staff = await requireStaff("konfigurasi");
    if (staff.mfa === "perlu_kode") throw new AppError("BUTUH_MFA", "Verifikasi MFA dulu di Pengaturan.", 403);
    if (!googleConfigured()) throw new AppError("BELUM_TERHUBUNG", "GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET belum diisi di server.", 409);
    const state = randomToken();
    (await cookies()).set("apf_oauth", state, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/api/google", maxAge: 600 });
    const masteran = new URL(req.url).searchParams.get("masteran") === "1";
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: env().GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code", access_type: "offline", prompt: "consent", include_granted_scopes: "true",
      scope: [...SCOPE_BASE, ...(masteran ? [SCOPE_MASTERAN] : [])].join(" "), state,
    }).toString();
    return NextResponse.redirect(url);
  } catch (e) { return failure(e); }
}
