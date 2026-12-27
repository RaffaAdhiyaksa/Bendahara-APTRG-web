import { after } from "next/server";
import { recordSchema } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { mutation, must } from "@/server/http";
import { notify } from "@/server/push";
import { requireStaff } from "@/server/staff";
import { trackingHash, trackingToken } from "@/server/crypto";
import { orStored, toRpcPayload } from "@/server/submissions";
import { sessionClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

export const maxDuration = 60;
export const POST = mutation(async (raw) => {
  const staff = await requireStaff("catat");
  const data = recordSchema.parse(raw);
  const db = await sessionClient();
  const result = await orStored(db, data.idempotency_key, async () => must(db.rpc("record_transaction", {
    p: { ...toRpcPayload(data, (await requireSession("staf")).id), tracking_hash: data.kind === "REIMBURSE" ? trackingHash(trackingToken(data.idempotency_key)) : null },
  })));
  after(syncQuietly);
  after(() => notify(result.receipt.id, staff.id));
  return result;
});
