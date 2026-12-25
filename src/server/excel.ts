import "server-only";
import writeExcelFile, { type SheetData } from "write-excel-file/node";
import { CATEGORY, INCOME, KIND, PAYMENT, REVIEW, wibDate } from "@/lib/domain";
import type { ListRow } from "./filters";
import { must } from "./http";
import { sessionClient } from "./supabase";

type Detail = {
  id: string; code: string; kind: string; version: number; buyer_name: string; purpose: string; purchase_date: string; first_submitted_at: string; total: number; review_status: string; payment_status: string;
  recipient_bank: string | null; recipient_name: string | null; recipient_last4: string | null;
  transaction_items: { version: number; position: number; name: string; qty: number; unit: string; unit_price: number; subtotal: number }[];
  transaction_allocations: { version: number; position: number; amount: number; teams: { name: string } }[];
  transaction_files: { version: number; files: { id: string; kind: string; drive_file_id: string | null } }[];
};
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
  const db = await sessionClient(), keep = rows.filter((r) => r.review_status !== "DITOLAK" && r.payment_status !== "DIBATALKAN");
  const paidOn = new Map(keep.map((r) => [r.id, r.paid_on])), found: Detail[] = [];
  for (let i = 0; i < keep.length; i += 100) {
    found.push(...await must(db.from("transactions").select(`id, code, kind, version, buyer_name, purpose, purchase_date, first_submitted_at, total, review_status, payment_status, recipient_bank, recipient_name, recipient_last4,
      transaction_items(version, position, name, qty, unit, unit_price, subtotal), transaction_allocations(version, position, amount, teams(name)), transaction_files(version, files(id, kind, drive_file_id))`)
      .in("id", keep.slice(i, i + 100).map((r) => r.id))) as unknown as Detail[]);
  }
  found.sort((a, b) => a.first_submitted_at.localeCompare(b.first_submitted_at));
  const body: Record<keyof typeof SHEETS, Value[][]> = { Reimburse: [], Langsung: [], Barang: [], "Beban per tim": [] };
  for (const t of found) {
    const now = <T extends { version: number; position?: number }>(l: T[]) => l.filter((x) => x.version === t.version).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const items = now(t.transaction_items), teams = now(t.transaction_allocations), files = now(t.transaction_files).map((f) => f.files);
    const links = (kind: string) => files.filter((f) => f.kind === kind).map((f) => (f.drive_file_id ? `https://drive.google.com/open?id=${f.drive_file_id}` : `${origin}/api/bendahara/berkas/${f.id}`)).join(", ") || null;
    const form: Value[] = [wib(t.first_submitted_at), t.buyer_name, teams.map((a) => a.teams.name).join(", "), day(t.purchase_date),
      items.map((i) => `${i.name} ${Number(i.qty).toLocaleString("id-ID")} ${i.unit}`).join(", "), t.total, null];
    const tail: Value[] = [REVIEW[t.review_status]!.label, PAYMENT[t.payment_status]!.label, day(paidOn.get(t.id) ?? null), links("BUKTI_BAYAR")];
    if (t.kind === "REIMBURSE") body.Reimburse.push([...form, `${t.recipient_bank} ••••${t.recipient_last4} a.n. ${t.recipient_name}`, links("NOTA"), links("INVOICE"), t.code, t.purpose, ...tail]);
    else body.Langsung.push([...form, links("NOTA"), t.code, t.purpose, ...tail]);
    for (const i of items) body.Barang.push([t.code, KIND[t.kind]!, t.buyer_name, i.name, Number(i.qty), i.unit, i.unit_price, i.subtotal]);
    for (const a of teams) body["Beban per tim"].push([t.code, KIND[t.kind]!, a.teams.name, a.amount, PAYMENT[t.payment_status]!.label]);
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

type Entry = { id: string; category: string; amount: number; occurred_on: string; created_at: string; reverses_id: string | null; reason: string | null; payments: { reference: string | null; transactions: { code: string; buyer_name: string; purpose: string } } | null; incomes: { source: string; reference: string | null } | null };
type Income = { amount: number; received_on: string; source: string; reference: string | null; note: string | null; status: string };
type Summary = { period: string; opening: number; income: number; reimburse: number; direct: number; cash: number; owed: number; available: number; teams: { name: string; budget: number; spent: number; committed: number }[] };
/** Laporan kas periode aktif untuk serah terima atau LPJ. Saldo berjalan dihitung dari buku kas yang sama dengan aplikasi. */
export async function cashReport(): Promise<Uint8Array> {
  const db = await sessionClient();
  const { id: period } = await must(db.from("periods").select("id").eq("active", true).single());
  // PostgREST membatasi satu jawaban 1000 baris.
  const all = async <T,>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) => {
    const rows: T[] = [];
    for (;;) { const part = await must(page(rows.length, rows.length + 999) as never) as T[]; rows.push(...part); if (part.length < 1000) return rows; }
  };
  const [s, ledger, incomes]: [Summary, Entry[], Income[]] = await Promise.all([
    must(db.rpc("dashboard_summary")),
    all<Entry>((a, b) => db.from("ledger_entries").select("id, category, amount, occurred_on, created_at, reverses_id, reason, payments(reference, transactions(code, buyer_name, purpose)), incomes(source, reference)").eq("period_id", period).order("created_at").order("id").range(a, b)),
    all<Income>((a, b) => db.from("incomes").select("amount, received_on, source, reference, note, status").eq("period_id", period).order("received_on").order("id").range(a, b)),
  ]);
  // Saldo awal selalu di atas, sisanya urut tanggal kejadian supaya gampang dicocokkan dengan mutasi.
  const first = (e: Entry) => Number(e.category !== "SALDO_AWAL");
  ledger.sort((a, b) => first(a) - first(b) || a.occurred_on.localeCompare(b.occurred_on) || a.created_at.localeCompare(b.created_at));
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
