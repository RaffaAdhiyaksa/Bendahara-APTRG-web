import { after } from "next/server";
import { reviseSchema } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { clientKey, mutation, must, rateLimit } from "@/server/http";
import { type Receipt, toRpcPayload } from "@/server/submissions";
import { serviceClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

export const maxDuration = 60;
export const POST = mutation(async (raw, req) => {
  await rateLimit("kirim", clientKey(req), 200, 3600);
  const data = reviseSchema.parse(raw);
  const session = await requireSession("revisi");
  const { id: _id, ...receipt }: Receipt = await must(serviceClient().rpc("revise_guest", { p: toRpcPayload(data, session.id) }));
  void _id;
  after(syncQuietly);
  return { receipt };
});
