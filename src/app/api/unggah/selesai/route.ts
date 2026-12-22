import { z } from "zod";
import { uuid } from "@/lib/schema";
import { mutation } from "@/server/http";
import { finishUpload } from "@/server/uploads";

const body = z.object({ scope: z.enum(["baru", "revisi", "staf"]), file_id: uuid });
export const maxDuration = 30;
export const POST = mutation(async (raw) => {
  const b = body.parse(raw);
  return finishUpload(b.scope, b.file_id);
});
