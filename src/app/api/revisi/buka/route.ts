import { codeSchema } from "@/lib/schema";
import { randomToken, sha256 } from "@/server/crypto";
import { deviceHash } from "@/server/device";
import { clientKey, mutation, must, rateLimit } from "@/server/http";
import { serviceClient } from "@/server/supabase";
import { setSessionCookie } from "@/server/uploads";

export const POST = mutation(async (raw, req) => {
  await rateLimit("lacak", clientKey(req), 200, 600);
  const { code } = codeSchema.parse(raw);
  const session = randomToken();
  const data = await must(serviceClient().rpc("open_revision", { p_code: code, p_hash: await deviceHash(code), p_token_hash: sha256(session) }));
  await setSessionCookie("revisi", session);
  return data;
});
