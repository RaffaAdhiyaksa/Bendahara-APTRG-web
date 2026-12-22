import { after } from "next/server";
import { STAFF_RPC, type StaffAction, staffActions } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { AppError, mutation, must } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const maxDuration = 60;
/** Validasi di sini, otorisasi di fungsi SQL (auth.uid, hak peran, dan MFA). */
export const POST = mutation(async (raw, _req, ctx) => {
  const { aksi } = await ctx.params;
  if (!aksi || !Object.hasOwn(staffActions, aksi)) throw new AppError("TIDAK_DITEMUKAN", "Tindakan tidak dikenal.", 404);
  const action = aksi as StaffAction;
  await requireStaff();
  const args = staffActions[action].parse(raw);
  const data = await must((await sessionClient()).rpc(STAFF_RPC[action], args));
  if (action !== "mutationCandidates") after(syncQuietly);
  return { data: data ?? null };
});
