import { trackSchema } from "@/lib/schema";
import { trackingHash } from "@/server/crypto";
import { AppError, clientKey, mutation, must, rateLimit } from "@/server/http";
import { serviceClient } from "@/server/supabase";

export const POST = mutation(async (raw, req) => {
  await rateLimit("lacak", clientKey(req), 20, 600);
  const { code, token } = trackSchema.parse(raw);
  const found = await must(serviceClient().rpc("track_status", { p_code: code, p_hash: trackingHash(token) }));
  if (!found) throw new AppError("TIDAK_DITEMUKAN", "Kode atau token tidak cocok.", 404);
  return found;
});
