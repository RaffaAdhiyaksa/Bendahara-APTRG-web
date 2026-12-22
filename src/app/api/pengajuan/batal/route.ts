import { after } from "next/server";
import { codeSchema } from "@/lib/schema";
import { deviceHash } from "@/server/device";
import { syncQuietly } from "@/server/google/sync";
import { clientKey, mutation, must, rateLimit } from "@/server/http";
import { serviceClient } from "@/server/supabase";

export const POST = mutation(async (raw, req) => {
  await rateLimit("lacak", clientKey(req), 200, 600);
  const { code } = codeSchema.parse(raw);
  await must(serviceClient().rpc("withdraw_guest", { p_code: code, p_hash: await deviceHash(code) }));
  after(syncQuietly);
});
