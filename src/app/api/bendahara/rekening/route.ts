import { z } from "zod";
import { uuid } from "@/lib/schema";
import { decrypt } from "@/server/crypto";
import { mutation, must, rateLimit } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { ACCOUNT_CONTEXT } from "@/server/submissions";
import { sessionClient } from "@/server/supabase";

export const POST = mutation(async (raw) => {
  const staff = await requireStaff("lihat_rekening");
  await rateLimit("rekening", staff.id, 60, 3600);
  const { id } = z.object({ id: uuid }).parse(raw);
  return { account: decrypt(await must((await sessionClient()).rpc("reveal_account", { p_id: id })), ACCOUNT_CONTEXT) };
});
