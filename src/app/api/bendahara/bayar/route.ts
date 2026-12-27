import { after } from "next/server";
import { paymentSchema, uuid } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { mutation, must } from "@/server/http";
import { notify } from "@/server/push";
import { requireStaff } from "@/server/staff";
import { sessionClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

const body = paymentSchema.extend({ transaction_id: uuid, idempotency_key: uuid });
export const maxDuration = 60;
export const POST = mutation(async (raw) => {
  const staff = await requireStaff("bayar");
  const p = body.parse(raw);
  const session = await requireSession("staf");
  const status = await must((await sessionClient()).rpc("record_payment", { p: { ...p, upload_session_id: session.id } }));
  after(syncQuietly);
  after(() => notify(p.transaction_id, staff.id));
  return { status };
});
