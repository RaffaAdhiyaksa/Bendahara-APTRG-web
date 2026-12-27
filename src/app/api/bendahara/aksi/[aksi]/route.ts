import { after } from "next/server";
import { STAFF_RPC, type StaffAction, staffActions } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { AppError, mutation, must } from "@/server/http";
import { notify } from "@/server/push";
import { requireStaff } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

export const maxDuration = 60;
/** Validasi di sini, otorisasi di fungsi SQL (auth.uid, hak peran, dan MFA). */
export const POST = mutation(async (raw, _req, ctx) => {
  const { aksi } = await ctx.params;
  if (!aksi || !Object.hasOwn(staffActions, aksi)) throw new AppError("TIDAK_DITEMUKAN", "Tindakan tidak dikenal.", 404);
  const action = aksi as StaffAction;
  const staff = await requireStaff();
  const args = staffActions[action].parse(raw);
  const data = await must((await sessionClient()).rpc(STAFF_RPC[action], args));
  if (action !== "mutationCandidates") after(syncQuietly);
  if ("p_payment" in args) after(async () => {
    const { data: p } = await serviceClient().from("payments").select("transaction_id").eq("id", args.p_payment).single();
    if (p) await notify(p.transaction_id, staff.id);
  });
  else if (action === "review") after(() => notify((args as { p_id: string }).p_id, staff.id));
  return { data: data ?? null };
});
