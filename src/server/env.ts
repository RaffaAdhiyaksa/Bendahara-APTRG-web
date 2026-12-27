import "server-only";
import { z } from "zod";

const key32 = z.string().refine((v) => Buffer.from(v, "base64").length === 32, "harus 32 byte base64");
const schema = z.object({
  APP_URL: z.url(),
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  ACCOUNT_ENC_KEY: key32,
  TOKEN_SECRET: key32,
  CRON_SECRET: z.string().min(24).optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  NOTA_AI_MODEL: z.string().optional(),
  NOTA_AI_URL: z.url().default("https://ai-gateway.vercel.sh/v1"),
  AI_GATEWAY_API_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_EXPECTED_EMAIL: z.string().optional(),
  GOOGLE_MASTERAN_ID: z.string().optional(),
});
let cached: z.infer<typeof schema> | undefined;

/** Dibaca saat dipakai, supaya build tidak butuh rahasia. Pesan galat hanya memuat nama variabel. */
export function env() {
  if (cached) return cached;
  const filled = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  const r = schema.safeParse(filled);
  if (!r.success) throw new Error(`Konfigurasi belum lengkap: ${[...new Set(r.error.issues.map((i) => i.path.join(".")))].join(", ")}`);
  return (cached = r.data);
}
export const secureCookies = () => env().APP_URL.startsWith("https://");
