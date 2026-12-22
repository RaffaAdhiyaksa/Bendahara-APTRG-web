import { NextResponse } from "next/server";
import { uuid } from "@/lib/schema";
import { getConnection, googleApi } from "@/server/google/connection";
import { AppError, failure } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

/** Bukti hanya untuk bendahara: tautan 60 detik dari penyimpanan sementara, atau dialirkan dari Drive privat. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireStaff();
    const id = uuid.parse((await ctx.params).id);
    const { data: f } = await (await sessionClient()).from("files").select("storage_path, in_storage, drive_file_id, mime").eq("id", id).eq("status", "TERLAMPIR").maybeSingle();
    if (!f) throw new AppError("TIDAK_DITEMUKAN", "Berkas tidak ditemukan.", 404);
    if (f.in_storage) {
      const { data, error } = await serviceClient().storage.from("bukti").createSignedUrl(f.storage_path, 60);
      if (error) throw new AppError("GAGAL", "Berkas belum bisa dibuka. Coba lagi.", 502);
      return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "no-store" } });
    }
    const c = await getConnection();
    if (!c || !f.drive_file_id) throw new AppError("GAGAL", "Google Drive belum terhubung.", 502);
    const r = await googleApi(c).download(f.drive_file_id);
    return new Response(r.body, { headers: { "content-type": f.mime, "content-disposition": "inline", "x-content-type-options": "nosniff", "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  } catch (e) { return failure(e); }
}
