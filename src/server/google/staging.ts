import "server-only";
import { serviceClient } from "../supabase";
import { type GoogleApi, GoogleError } from "./api";

type Cell = string | number | boolean;
export type Row = [string, ...Cell[]];
export type TabRows = Record<string, Row[]>;

/** Kolom A selalu ID tetap per entitas. Pemetaan lengkap ada di docs/PEMETAAN-SHEETS.md. */
export const TABS: Record<string, string[]> = {
  Pengajuan: ["id", "kode", "jenis", "periode", "versi", "pembeli", "kebutuhan", "tim", "tanggal_beli", "diajukan_utc", "terlambat", "total", "status_tinjau", "status_bayar", "bank", "rekening_tersamar", "penerima", "sumber_dana", "diperbarui_utc"],
  Barang: ["id", "kode", "versi", "aktif", "urutan", "nama", "jumlah", "satuan", "harga_satuan", "subtotal", "nota_drive_id"],
  Alokasi: ["id", "kode", "versi", "aktif", "tim_id", "tim", "nominal"],
  Pembayaran: ["id", "kode", "metode", "nominal", "tanggal_bayar", "referensi", "status", "masalah", "bukti_drive"],
  Berkas: ["id", "kode", "jenis", "nama_asli", "drive_id", "md5", "salinan_terverifikasi"],
  Pemasukan: ["id", "periode", "nominal", "tanggal_masuk", "sumber", "referensi", "status"],
};
const lastCol = (tab: string) => String.fromCharCode(64 + TABS[tab]!.length);

export async function transactionRows(id: string): Promise<TabRows> {
  const db = serviceClient();
  const { data: t, error } = await db.from("transactions").select(
    "*, transaction_items(*), transaction_allocations(*, teams(name)), payments(*), files!files_transaction_id_fkey(*)").eq("id", id).single();
  if (error) throw new Error("Transaksi tidak terbaca");
  const files = t.files as { id: string; kind: string; original_name: string; drive_file_id: string | null; md5: string | null; drive_verified_at: string | null }[];
  const items = t.transaction_items as { id: string; version: number; position: number; name: string; qty: number; unit: string; unit_price: number; subtotal: number; receipt_file_id: string }[];
  const payments = t.payments as { id: string; method: string; amount: number; paid_on: string; reference: string | null; status: string; issues: string[]; proof_file_id: string | null; proof_url: string | null }[];
  const drive = (id: string | null) => files.find((f) => f.id === id)?.drive_file_id ?? "";
  const allocs = (t.transaction_allocations as { version: number; team_id: string; position: number; amount: number; teams: { name: string } | null }[]).sort((a, b) => a.position - b.position);
  return {
    Pengajuan: [[t.id, t.code, t.kind, t.period_id, t.version, t.buyer_name, t.purpose, allocs.filter((a) => a.version === t.version).map((a) => a.teams?.name).join(", "),
      t.purchase_date, t.first_submitted_at, t.is_late, t.total, t.review_status, t.payment_status, t.recipient_bank ?? "", t.recipient_last4 ? `••••${t.recipient_last4}` : "", t.recipient_name ?? "", t.fund_source ?? "", t.updated_at]],
    Barang: items.map((i): Row => [i.id, t.code, i.version, i.version === t.version, i.position, i.name, Number(i.qty), i.unit, i.unit_price, i.subtotal, drive(i.receipt_file_id)]),
    Alokasi: allocs.map((a): Row => [`${t.id}:${a.version}:${a.team_id}`, t.code, a.version, a.version === t.version, a.team_id, a.teams?.name ?? "", a.amount]),
    Pembayaran: payments.map((p): Row => [p.id, t.code, p.method, p.amount, p.paid_on, p.reference ?? "", p.status, p.issues.join(", "), drive(p.proof_file_id) || (p.proof_url ?? "")]),
    Berkas: files.map((f): Row => [f.id, t.code, f.kind, f.original_name, f.drive_file_id ?? "", f.md5 ?? "", !!f.drive_verified_at]),
  };
}
export async function incomeRows(id: string): Promise<TabRows> {
  const { data: i, error } = await serviceClient().from("incomes").select("*").eq("id", id).single();
  if (error) throw new Error("Pemasukan tidak terbaca");
  return { Pemasukan: [[i.id, i.period_id, i.amount, i.received_on, i.source, i.reference ?? "", i.status]] };
}

async function idIndex(api: GoogleApi, sheet: string, tab: string): Promise<Map<string, number>> {
  const header = (await api.values(sheet, `${tab}!A1:${lastCol(tab)}1`))[0] ?? [];
  if (TABS[tab]!.some((h, i) => header[i] !== h)) throw new GoogleError(`Header tab ${tab} di staging berubah. Kembalikan dulu sebelum sinkronisasi.`, 409);
  return new Map((await api.values(sheet, `${tab}!A2:A`)).map((r, i) => [String(r[0] ?? ""), i + 2]));
}
/** Tulis per ID: baris lama diperbarui, baris baru ditambah. Mengulang hasilnya sama. */
export async function upsertRows(api: GoogleApi, sheet: string, rows: TabRows) {
  for (const [tab, list] of Object.entries(rows)) {
    if (!list.length) continue;
    const index = await idIndex(api, sheet, tab);
    const known = list.filter((r) => index.has(r[0]));
    const fresh = list.filter((r) => !index.has(r[0]));
    if (known.length) await api.update(sheet, known.map((r) => ({ range: `${tab}!A${index.get(r[0])}:${lastCol(tab)}${index.get(r[0])}`, values: [r] })));
    if (fresh.length) await api.append(sheet, `${tab}!A1:${lastCol(tab)}1`, fresh);
  }
}

export type Preview = { tab: string; id: string; action: "baru" | "perbarui" | "belum diketahui"; summary: string }[];
/** Pratinjau tanpa menulis apa pun ke Google. */
export async function previewRows(api: GoogleApi | null, sheet: string | null, rows: TabRows[]): Promise<Preview> {
  const out: Preview = [];
  const index = new Map<string, Map<string, number>>();
  for (const set of rows) for (const [tab, list] of Object.entries(set)) {
    if (api && sheet && !index.has(tab)) index.set(tab, await idIndex(api, sheet, tab));
    for (const r of list) out.push({ tab, id: r[0], action: !index.has(tab) ? "belum diketahui" : index.get(tab)!.has(r[0]) ? "perbarui" : "baru", summary: r.slice(1, 7).join(" · ") });
  }
  return out;
}

export type Difference = { code: string; problem: string }[];
export async function differences(api: GoogleApi, sheet: string): Promise<Difference> {
  await idIndex(api, sheet, "Pengajuan");
  const at = (h: string) => TABS.Pengajuan!.indexOf(h);
  const remote = new Map((await api.values(sheet, `Pengajuan!A2:${lastCol("Pengajuan")}`)).map((r) => [String(r[0]), r]));
  const out: Difference = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await serviceClient().from("transactions").select("id, code, total, review_status, payment_status").order("id").range(from, from + 999);
    if (error) throw new Error("Transaksi tidak terbaca");
    for (const t of data) {
      const r = remote.get(t.id);
      remote.delete(t.id);
      if (!r) out.push({ code: t.code, problem: "Belum ada di staging" });
      else if (Number(r[at("total")]) !== t.total) out.push({ code: t.code, problem: `Total berbeda: aplikasi ${t.total}, staging ${r[at("total")]}` });
      else if (r[at("status_tinjau")] !== t.review_status || r[at("status_bayar")] !== t.payment_status) out.push({ code: t.code, problem: "Status berbeda" });
    }
    if (data.length < 1000) break;
  }
  for (const r of remote.values()) out.push({ code: String(r[1] ?? "?"), problem: "Ada di staging, tidak ada di aplikasi" });
  return out;
}
