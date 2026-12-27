import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** CSP dengan nonce untuk semua halaman, dan penyegaran sesi untuk area bendahara. */
export async function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const storage = new URL(process.env.SUPABASE_URL ?? "http://localhost").origin;
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${storage}`, `connect-src 'self' ${storage}${dev ? " ws:" : ""}`, "font-src 'self'", `frame-src 'self' ${storage}`, "worker-src 'self'", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  let res = NextResponse.next({ request: { headers } });

  if (/^\/(api\/)?(bendahara|mfa|google)/.test(req.nextUrl.pathname) && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    const db = createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
      cookieOptions: { httpOnly: true, sameSite: "lax", secure: !!process.env.APP_URL?.startsWith("https://"), path: "/" },
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          for (const c of list) req.cookies.set(c.name, c.value);
          headers.set("cookie", req.cookies.toString());
          res = NextResponse.next({ request: { headers } });
          for (const c of list) res.cookies.set(c.name, c.value, c.options);
        },
      },
    });
    const { data } = await db.auth.getClaims();
    if (!data && req.nextUrl.pathname.startsWith("/bendahara")) return NextResponse.redirect(new URL(`/masuk?${new URLSearchParams({ lanjut: req.nextUrl.pathname + req.nextUrl.search })}`, req.url));
  }
  res.headers.set("content-security-policy", csp);
  return res;
}
export const config = { matcher: [{ source: "/((?!_next/static|_next/image|images/|favicon|apple-touch-icon|sw\\.js|\\w+\\.webmanifest).*)" }] };
