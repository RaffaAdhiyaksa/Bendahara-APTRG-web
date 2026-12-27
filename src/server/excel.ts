import "server-only";
import writeExcelFile, { type SheetData } from "write-excel-file/node";
import { CATEGORY, INCOME, KIND, PAYMENT, REVIEW, wibDate } from "@/lib/domain";
import type { ListRow } from "./filters";
import { loadBooks, loadDetails } from "./report";

type Value = string | number | Date | null;
/** Header Masteran 2026/2027 yang dibaca 22 Desember 2026, supaya kolomnya bisa disalin langsung ke tab yang sama. */
const FORM = ["Cap waktu", "Nama Pembeli", "Kebutuhan / Tim Lomba", "Tanggal Pembelian", "Nama Barang & Jumlah barang", "Nominal Harga (Rp)", "BUKTI NOTA YANG BAIK DAN BENAR"];
const SHEETS = {
  Reimburse: { head: [...FORM, "Rekening Tujuan", "BUKTI NOTA", "INVOICE", "Kode", "Kebutuhan", "Status tinjau", "Status bayar", "Tanggal bayar", "Bukti bayar"], width: [19, 22, 24, 16, 44, 18, 14, 32, 40, 40, 15, 30, 19, 19, 14, 40] },
  Langsung: { head: [...FORM, "BUKTI NOTA", "Kode", "Kebutuhan", "Status tinjau", "Status bayar", "Tanggal bayar", "Bukti bayar"], width: [19, 22, 24, 16, 44, 18, 14, 40, 15, 30, 19, 19, 14, 40] },
  Barang: { head: ["Kode", "Jenis", "Pembeli", "Nama barang", "Jumlah", "Satuan", "Harga satuan (Rp)", "Subtotal (Rp)"], width: [15, 12, 22, 36, 10, 10, 18, 18] },
  "Beban per tim": { head: ["Kode", "Jenis", "Tim", "Beban (Rp)", "Status bayar"], width: [15, 12, 26, 18, 19] },
} as const;

/** Excel tidak mengenal zona waktu, jadi waktu WIB ditulis apa adanya. */
const wib = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000);
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

/** Buku kerja untuk disalin ke spreadsheet. Yang ditolak atau dibatalkan tidak ikut, dan nomor rekening tetap tersamar. */
export async function workbook(rows: ListRow[], origin: string): Promise<Uint8Array> {
  const keep = rows.filter((r) => r.review_status !== "DITOLAK" && r.payment_status !== "DIBATALKAN");
  const paidOn = new Map(keep.map((r) => [r.id, r.paid_on])), found = await loadDetails(keep.map((r) => r.id));
  const body: Record<keyof typeof SHEETS, Value[][]> = { Reimburse: [], Langsung: [], Barang: [], "Beban per tim": [] };
  for (const t of found) {
    const { items, teams, files } = t;
    const links = (kind: string) => files.filter((f) => f.kind === kind).map((f) => (f.drive_file_id ? `https://drive.google.com/open?id=${f.drive_file_id}` : `${origin}/api/bendahara/berkas/${f.id}`)).join(", ") || null;
    const form: Value[] = [wib(t.first_submitted_at), t.buyer_name, teams.map((a) => a.name).join(", "), day(t.purchase_date),
      items.map((i) => `${i.name} ${Number(i.qty).toLocaleString("id-ID")} ${i.unit}`).join(", "), t.total, null];
    const tail: Value[] = [REVIEW[t.review_status]!.label, PAYMENT[t.payment_status]!.label, day(paidOn.get(t.id) ?? null), links("BUKTI_BAYAR")];
    if (t.kind === "REIMBURSE") body.Reimburse.push([...form, `${t.recipient_bank} ••••${t.recipient_last4} a.n. ${t.recipient_name}`, links("NOTA"), links("INVOICE"), t.code, t.purpose, ...tail]);
    else body.Langsung.push([...form, links("NOTA"), t.code, t.purpose, ...tail]);
    for (const i of items) body.Barang.push([t.code, KIND[t.kind]!, t.buyer_name, i.name, Number(i.qty), i.unit, i.unit_price, i.subtotal]);
    for (const a of teams) body["Beban per tim"].push([t.code, KIND[t.kind]!, a.name, a.amount, PAYMENT[t.payment_status]!.label]);
  }
  return book((Object.keys(SHEETS) as (keyof typeof SHEETS)[]).map((sheet) => ({ sheet, ...SHEETS[sheet], rows: body[sheet] })));
}
function book(sheets: { sheet: string; head: readonly string[]; width: readonly number[]; rows: Value[][] }[]): Promise<Uint8Array> {
  // Teks selalu bertipe String, jadi isian yang diawali "=" tidak pernah dijalankan sebagai rumus.
  const cell = (v: Value, head: string) => (v === null ? null : typeof v === "string" ? { value: v, type: String } : typeof v === "number" ? { value: v, type: Number, format: head.includes("Rp") ? "#,##0" : "General" }
    : { value: v, type: Date, format: head === "Cap waktu" ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy" });
  return writeExcelFile(sheets.map(({ sheet, head, width, rows }) => ({
    sheet, stickyRowsCount: 1, columns: width.map((w) => ({ width: w })),
    data: [head.map((value) => ({ value, type: String, fontWeight: "bold" as const })), ...rows.map((r) => r.map((v, i) => cell(v, head[i]!)))] as SheetData,
  }))).toBuffer();
}

/** Laporan kas periode aktif untuk serah terima atau LPJ. Saldo berjalan dihitung dari buku kas yang sama dengan aplikasi. */
export async function cashReport(): Promise<Uint8Array> {
  const { summary: s, ledger, incomes } = await loadBooks();
  let balance = 0;
  return book([
    { sheet: "Ringkasan", head: ["Keterangan", "Nominal (Rp)"], width: [40, 20], rows: [[`Periode ${s.period}, dicetak ${wibDate()}`, null], ["Saldo awal", s.opening], ["Pemasukan terverifikasi", s.income], ["Reimburse dibayar", -s.reimburse], ["Pembelian langsung", -s.direct], ["Saldo kas", s.cash], ["Tagihan belum dibayar", -s.owed], ["Saldo tersedia", s.available]] },
    { sheet: "Buku kas", head: ["Tanggal", "Jenis", "Kode", "Keterangan", "Referensi", "Masuk (Rp)", "Keluar (Rp)", "Saldo (Rp)"], width: [13, 28, 15, 44, 22, 18, 18, 18], rows: ledger.map((e) => {
      balance += e.amount;
      const t = e.payments?.transactions;
      return [day(e.occurred_on), `${e.reverses_id ? "Pembalik: " : ""}${CATEGORY[e.category]}`, t?.code ?? null, [t && `${t.buyer_name}, ${t.purpose}`, e.incomes?.source, e.reason].filter(Boolean).join(". ") || null, e.payments?.reference ?? e.incomes?.reference ?? null, e.amount > 0 ? e.amount : null, e.amount < 0 ? -e.amount : null, balance];
    }) },
    { sheet: "Pemasukan", head: ["Tanggal masuk", "Sumber", "Nominal (Rp)", "Referensi", "Catatan", "Status"], width: [15, 34, 18, 22, 34, 22], rows: incomes.map((i) => [day(i.received_on), i.source, i.amount, i.reference, i.note, INCOME[i.status]!.label]) },
    { sheet: "Anggaran", head: ["Tim", "Anggaran (Rp)", "Dibayar (Rp)", "Disetujui, belum dibayar (Rp)", "Sisa (Rp)"], width: [28, 18, 18, 28, 18], rows: s.teams.map((t) => [t.name, t.budget, t.spent, t.committed, t.budget - t.spent - t.committed]) },
  ]);
}
