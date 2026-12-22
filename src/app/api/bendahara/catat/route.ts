import { after } from "next/server";
import { recordSchema } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { mutation, must } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { toRpcPayload, type Receipt } from "@/server/submissions";
import { sessionClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

export const maxDuration = 60;
export const POST = mutation(async (raw) => {
  await requireStaff("catat");
  const data = recordSchema.parse(raw);
  const session = await requireSession("staf");
  const receipt: Receipt = await must((await sessionClient()).rpc("record_transaction", { p: toRpcPayload(data, session.id) }));
  after(syncQuietly);
  return { receipt };
});
