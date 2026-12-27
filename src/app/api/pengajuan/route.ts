import { after } from "next/server";
import { guestSubmitSchema } from "@/lib/schema";
import { syncQuietly } from "@/server/google/sync";
import { clientKey, mutation, rateLimit } from "@/server/http";
import { notify } from "@/server/push";
import { submitGuest } from "@/server/submissions";

export const maxDuration = 60;
export const POST = mutation(async (raw, req) => {
  await rateLimit("kirim", clientKey(req), 200, 3600);
  // Halaman yang terbuka sejak versi lama belum mengirim jenis.
  const data = guestSubmitSchema.parse({ kind: "REIMBURSE", ...(raw as object) });
  const { id, ...result } = await submitGuest(data);
  after(syncQuietly);
  after(() => notify(id));
  return result;
});
