import { z } from "zod";
import { uuid } from "@/lib/schema";
import { mutation, must } from "@/server/http";
import { NOTA_FILE, type NotaFile, readNota } from "@/server/nota";
import { requireStaff } from "@/server/staff";
import { serviceClient } from "@/server/supabase";

export const maxDuration = 60;
/** Peninjau membaca satu nota yang belum sempat dibaca pengirimnya. */
export const POST = mutation(async (raw, req) => {
  const staff = await requireStaff("tinjau"), { file_id } = z.object({ file_id: uuid }).parse(raw);
  const f = await must(serviceClient().from("files").select(NOTA_FILE).eq("id", file_id).eq("kind", "NOTA").eq("status", "TERLAMPIR").single());
  await readNota(f as NotaFile, req, staff.id);
});
