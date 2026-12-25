import { csvCell, KIND, PAYMENT, REVIEW, wibDate } from "@/lib/domain";
import { cashReport, workbook } from "@/server/excel";
import { filterSchema, type ListResult } from "@/server/filters";
import { failure, must } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

export const maxDuration = 60;
const xlsx = (file: Uint8Array, name: string) => new Response(new Uint8Array(file), {
  headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="aptrg-${name}-${wibDate()}.xlsx"`, "cache-control": "no-store" },
});
/** Unduhan sesuai filter: .xlsx berkolom sama dengan spreadsheet, CSV ringkas bertitik koma, atau laporan kas. Rekening penuh tidak pernah ikut. */
export async function GET(req: Request) {
  try {
    const staff = await requireStaff();
    const url = new URL(req.url), f = filterSchema.parse(Object.fromEntries(url.searchParams));
    const log = (action: string, detail: object) => serviceClient().rpc("log_event", { p_action: action, p_entity: "akun", p_id: staff.id, p_detail: detail, p_actor: staff.id });
    if (url.searchParams.get("format") === "kas") {
      const file = await cashReport();
      await log("EKSPOR_KAS", {});
      return xlsx(file, "laporan-kas");
    }
    const list: ListResult = await must((await sessionClient()).rpc("list_transactions", { p: { ...f, page: 1, size: 5000 } }));
    if (url.searchParams.get("format") === "xlsx") {
      const file = await workbook(list.rows, url.origin);
      // Hanya unduhan tanpa filter yang dihitung sebagai cadangan mingguan di Beranda.
      await log("EKSPOR_XLSX", { baris: list.rows.length, semua: Object.values(f).every((v) => v === undefined) });
      return xlsx(file, "riwayat");
    }
    const head = ["Kode", "Jenis", "Pembeli", "Kebutuhan", "Tim", "Tanggal beli", "Tanggal pengajuan", "Tanggal bayar", "Terlambat", "Total transaksi", f.team ? "Porsi tim" : "Nominal", "Status tinjau", "Status bayar"];
    const lines = list.rows.map((r) => [r.code, KIND[r.kind], r.buyer_name, r.purpose, r.teams, r.purchase_date, wibDate(new Date(r.first_submitted_at)), r.paid_on, r.is_late ? "Ya" : "Tidak", r.total, r.amount, REVIEW[r.review_status]?.label, PAYMENT[r.payment_status]?.label]);
    await log("EKSPOR_CSV", { baris: lines.length });
    return new Response(`\uFEFF${[head, ...lines].map((l) => l.map(csvCell).join(";")).join("\r\n")}`, {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="aptrg-riwayat-${wibDate()}.csv"`, "cache-control": "no-store" },
    });
  } catch (e) { return failure(e); }
}
