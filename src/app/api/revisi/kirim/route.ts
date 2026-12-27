import { after } from "next/server";
import { reviseSchema } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { clientKey, mutation, must, rateLimit } from "@/server/http";
import { notify } from "@/server/push";
import { forGuest, orStored, toRpcPayload } from "@/server/submissions";
import { serviceClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

export const maxDuration = 60;
export const POST = mutation(async (raw, req) => {
  await rateLimit("kirim", clientKey(req), 200, 3600);
  const data = reviseSchema.parse(raw);
  const db = serviceClient();
  const result = await orStored(db, data.idempotency_key, async () => must(db.rpc("revise_guest", { p: toRpcPayload(data, (await requireSession("revisi")).id) })));
  after(syncQuietly);
  after(() => notify(result.receipt.id));
  return forGuest(result);
});
