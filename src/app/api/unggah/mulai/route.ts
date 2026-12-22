import { z } from "zod";
import { uploadStartSchema } from "@/lib/schema";
import { clientKey, mutation, rateLimit } from "@/server/http";
import { startUpload } from "@/server/uploads";

const body = uploadStartSchema.extend({ scope: z.enum(["baru", "revisi", "staf"]) });
export const POST = mutation(async (raw, req) => {
  const { scope, ...input } = body.parse(raw);
  await rateLimit("unggah", clientKey(req), 120, 3600);
  return startUpload(scope, input);
});
