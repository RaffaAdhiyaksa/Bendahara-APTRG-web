import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env, secureCookies } from "./env";

/** Service role: hanya untuk jalur tamu yang sudah diperiksa server, unggahan, dan sinkronisasi. */
export function serviceClient() {
  return createClient(env().SUPABASE_URL, env().SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Klien dengan sesi bendahara, sehingga RLS dan auth.uid() berlaku di database. */
export async function sessionClient() {
  const jar = await cookies();
  return createServerClient(env().SUPABASE_URL, env().SUPABASE_ANON_KEY, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/" },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try { for (const c of list) jar.set(c.name, c.value, c.options); } catch { /* Server Component: proxy.ts yang menyegarkan cookie. */ }
      },
    },
  });
}
