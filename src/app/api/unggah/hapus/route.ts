import { z } from "zod";
import { uuid } from "@/lib/schema";
import { mutation } from "@/server/http";
import { removeUpload } from "@/server/uploads";

const body = z.object({ scope: z.enum(["baru", "revisi", "staf"]), file_id: uuid });
export const POST = mutation(async (raw) => {
  const b = body.parse(raw);
  await removeUpload(b.scope, b.file_id);
});
