import { z } from "zod";
import { canReadMasteran, getConnection, googleApi } from "@/server/google/connection";
import { readFormB1 } from "@/server/google/masteran";
import { GoogleError } from "@/server/google/api";
import { differences, incomeRows, previewRows, transactionRows } from "@/server/google/staging";
import { prepareStaging, runSync } from "@/server/google/sync";
import { env } from "@/server/env";
import { AppError, mutation, must } from "@/server/http";
import { requireStaff, requireTreasurer } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

const body = z.object({ action: z.enum(["siapkan", "sinkron", "pratinjau", "selisih", "baca_form", "putuskan"]) });
export const maxDuration = 60;
export const POST = mutation(async (raw) => {
  const { action } = body.parse(raw);
  const permission = action === "baca_form" ? "bayar" : action === "siapkan" || action === "putuskan" ? "konfigurasi" : null;
  await (permission ? requireStaff(permission) : requireTreasurer());
  const c = await getConnection();
  try {
    if (action === "pratinjau") {
      const { data: jobs } = await serviceClient().from("outbox").select("kind, entity_id").neq("status", "SELESAI").neq("kind", "BERKAS").order("created_at").limit(10);
      const rows = await Promise.all((jobs ?? []).map((j) => (j.kind === "PEMASUKAN" ? incomeRows(j.entity_id) : transactionRows(j.entity_id))));
      return { rows: await previewRows(c?.spreadsheet_id ? googleApi(c) : null, c?.spreadsheet_id ?? null, rows) };
    }
    if (action === "sinkron") {
      await must((await sessionClient()).rpc("retry_jobs"));
      return runSync(40);
    }
    if (!c) throw new AppError("BELUM_TERHUBUNG", "Google belum terhubung.", 409);
    if (action === "putuskan") {
      await must(serviceClient().from("google_connection").delete().eq("id", true).select("id"));
      return { ok: true };
    }
    const api = googleApi(c);
    if (action === "siapkan") return await prepareStaging(c, api);
    if (action === "selisih") {
      if (!c.spreadsheet_id) throw new AppError("BELUM_TERHUBUNG", "Staging belum disiapkan.", 409);
      return { rows: await differences(api, c.spreadsheet_id) };
    }
    if (!canReadMasteran(c)) throw new AppError("BELUM_TERHUBUNG", "Izin baca Masteran belum diberikan.", 409);
    const { rows, skipped } = await readFormB1(api, env().GOOGLE_MASTERAN_ID!);
    const db = await sessionClient();
    const result: Record<string, number> = skipped ? { TIDAK_TERBACA: skipped } : {};
    for (const p of rows) {
      const status: string = await must(db.rpc("ingest_form_payment", { p }));
      result[status] = (result[status] ?? 0) + 1;
    }
    return { result };
  } catch (e) {
    if (e instanceof GoogleError) throw new AppError("GOOGLE", e.message, 502);
    throw e;
  }
});
