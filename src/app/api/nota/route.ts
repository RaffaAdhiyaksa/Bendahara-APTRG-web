import { z } from "zod";
import { uuid } from "@/lib/schema";
import { AppError, clientKey, mutation } from "@/server/http";
import { NOTA_FILE, type NotaFile, readNota } from "@/server/nota";
import { serviceClient } from "@/server/supabase";
import { requireSession } from "@/server/uploads";

const body = z.object({ scope: z.enum(["baru", "revisi", "staf"]), file_id: uuid });
export const maxDuration = 60;
/** Baca satu foto nota milik sesi unggah ini. Hasilnya hanya usulan isian; pengirimnya tetap memeriksa dan mengirim sendiri. */
export const POST = mutation(async (raw, req) => {
  const b = body.parse(raw), s = await requireSession(b.scope);
  const owner = `upload_session_id.eq.${s.id}${s.transaction_id ? `,transaction_id.eq.${s.transaction_id}` : ""}`;
  const { data } = await serviceClient().from("files").select(NOTA_FILE).eq("id", b.file_id).eq("kind", "NOTA").neq("status", "MENUNGGU").or(owner).maybeSingle();
  if (!data) throw new AppError("BERKAS_TIDAK_SAH", "Berkas tidak ditemukan di sesi ini.", 404);
  return readNota(data as NotaFile, req, clientKey(req));
});
