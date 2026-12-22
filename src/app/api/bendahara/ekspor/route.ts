import { csvCell, KIND, PAYMENT, REVIEW, wibDate } from "@/lib/domain";
import { workbook } from "@/server/excel";
import { filterSchema, type ListResult } from "@/server/filters";
import { failure, must } from "@/server/http";
import { requireStaff } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

export const maxDuration = 60;
/** Unduhan sesuai filter: .xlsx berkolom sama dengan spreadsheet, atau CSV ringkas bertitik koma. Rekening penuh tidak pernah ikut. */
export async function GET(req: Request) {
  try {
    const staff = await requireStaff();
    const url = new URL(req.url), f = filterSchema.parse(Object.fromEntries(url.searchParams));
    const list: ListResult = await must((await sessionClient()).rpc("list_transactions", { p: { ...f, page: 1, size: 5000 } }));
    if (url.searchParams.get("format") === "xlsx") {
      const file = await workbook(list.rows, url.origin);
      await serviceClient().rpc("log_event", { p_action: "EKSPOR_XLSX", p_entity: "akun", p_id: staff.id, p_detail: { baris: list.rows.length }, p_actor: staff.id });
      return new Response(new Uint8Array(file), {
        headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="aptrg-riwayat-${wibDate()}.xlsx"`, "cache-control": "no-store" },
      });
    }
    const head = ["Kode", "Jenis", "Pembeli", "Kebutuhan", "Tim", "Tanggal beli", "Tanggal pengajuan", "Tanggal bayar", "Terlambat", "Total transaksi", f.team ? "Porsi tim" : "Nominal", "Status tinjau", "Status bayar"];
    const lines = list.rows.map((r) => [r.code, KIND[r.kind], r.buyer_name, r.purpose, r.teams, r.purchase_date, wibDate(new Date(r.first_submitted_at)), r.paid_on, r.is_late ? "Ya" : "Tidak", r.total, r.amount, REVIEW[r.review_status]?.label, PAYMENT[r.payment_status]?.label]);
    await serviceClient().rpc("log_event", { p_action: "EKSPOR_CSV", p_entity: "akun", p_id: staff.id, p_detail: { baris: lines.length }, p_actor: staff.id });
    return new Response(`\uFEFF${[head, ...lines].map((l) => l.map(csvCell).join(";")).join("\r\n")}`, {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="aptrg-riwayat-${wibDate()}.csv"`, "cache-control": "no-store" },
    });
  } catch (e) { return failure(e); }
}
