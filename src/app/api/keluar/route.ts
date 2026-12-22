import { mutation } from "@/server/http";
import { sessionClient } from "@/server/supabase";

export const POST = mutation(async () => {
  await (await sessionClient()).auth.signOut({ scope: "local" });
});
