import "server-only";
import { must } from "./http";
import { sessionClient } from "./supabase";

type Versioned = { version: number; position?: number };
type Item = Versioned & { name: string; qty: number; unit: string; unit_price: number; subtotal: number };
type File = { id: string; kind: string; mime: string; drive_file_id: string | null; storage_path: string; in_storage: boolean };
type Head = {
  id: string; code: string; kind: string; version: number; buyer_name: string; purpose: string; purchase_date: string; first_submitted_at: string; total: number; review_status: string; payment_status: string;
  recipient_bank: string | null; recipient_name: string | null; recipient_last4: string | null;
};
type Raw = Head & { transaction_items: Item[]; transaction_allocations: (Versioned & { amount: number; teams: { name: string } })[]; transaction_files: (Versioned & { files: File })[] };
export type Detail = Head & { items: Item[]; teams: { name: string; amount: number }[]; files: File[] };

/** Isi transaksi menurut versi terakhirnya, urut dari yang pertama diajukan. Diambil per 100 karena alamat permintaannya terbatas panjangnya. */
export async function loadDetails(ids: string[]): Promise<Detail[]> {
  const db = await sessionClient(), found: Raw[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    found.push(...await must(db.from("transactions").select(`id, code, kind, version, buyer_name, purpose, purchase_date, first_submitted_at, total, review_status, payment_status, recipient_bank, recipient_name, recipient_last4,
      transaction_items(version, position, name, qty, unit, unit_price, subtotal), transaction_allocations(version, position, amount, teams(name)), transaction_files(version, files(id, kind, mime, drive_file_id, storage_path, in_storage))`)
      .in("id", ids.slice(i, i + 100))) as unknown as Raw[]);
  }
  return found.sort((a, b) => a.first_submitted_at.localeCompare(b.first_submitted_at)).map(({ transaction_items, transaction_allocations, transaction_files, ...t }) => {
    const now = <T extends Versioned>(l: T[]) => l.filter((x) => x.version === t.version).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    return { ...t, items: now(transaction_items), teams: now(transaction_allocations).map((a) => ({ name: a.teams.name, amount: a.amount })), files: now(transaction_files).map((f) => f.files) };
  });
}

export type Entry = {
  id: string; category: string; amount: number; occurred_on: string; created_at: string; reverses_id: string | null; reason: string | null;
  payments: { reference: string | null; proof_file_id: string | null; transactions: { id: string; code: string; buyer_name: string; purpose: string } } | null;
  incomes: { source: string; reference: string | null } | null; ledger_allocations: { team_id: string; amount: number }[];
};
export type Income = { amount: number; received_on: string; source: string; reference: string | null; note: string | null; status: string };
type Summary = { period: string; opening: number; income: number; reimburse: number; direct: number; cash: number; owed: number; available: number; teams: { id: string; name: string; budget: number; spent: number; committed: number }[] };
/** Buku kas periode aktif: saldo awal selalu di atas, sisanya urut tanggal kejadian supaya gampang dicocokkan dengan mutasi. */
export async function loadBooks() {
  const db = await sessionClient();
  const { id: period } = await must(db.from("periods").select("id").eq("active", true).single());
  // PostgREST membatasi satu jawaban 1000 baris.
  const all = async <T,>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) => {
    const rows: T[] = [];
    for (;;) { const part = await must(page(rows.length, rows.length + 999) as never) as T[]; rows.push(...part); if (part.length < 1000) return rows; }
  };
  const [summary, ledger, incomes]: [Summary, Entry[], Income[]] = await Promise.all([
    must(db.rpc("dashboard_summary")),
    all<Entry>((a, b) => db.from("ledger_entries").select("id, category, amount, occurred_on, created_at, reverses_id, reason, payments(reference, proof_file_id, transactions(id, code, buyer_name, purpose)), incomes(source, reference), ledger_allocations(team_id, amount)").eq("period_id", period).order("created_at").order("id").range(a, b)),
    all<Income>((a, b) => db.from("incomes").select("amount, received_on, source, reference, note, status").eq("period_id", period).order("received_on").order("id").range(a, b)),
  ]);
  const first = (e: Entry) => Number(e.category !== "SALDO_AWAL");
  ledger.sort((a, b) => first(a) - first(b) || a.occurred_on.localeCompare(b.occurred_on) || a.created_at.localeCompare(b.created_at));
  return { summary, ledger, incomes };
}

export type Cash = { before: number; income: number; reimburse: number; direct: number; after: number };
export type Spend = { id: string; code: string; paid_on: string; amount: number };
/** Rekap buku kas untuk satu rentang tanggal. Setiap angka dijumlah dari catatan yang sama, jadi daftar transaksinya selalu cocok dengan ringkasannya. */
export function recap(ledger: Entry[], from: string | undefined, to: string | undefined) {
  const cash: Cash = { before: 0, income: 0, reimburse: 0, direct: 0, after: 0 }, spends = new Map<string, Spend>(), teams = new Map<string, number>(), incomes = new Map<string, number>();
  let voided = 0;
  for (const e of ledger) {
    if (to && e.occurred_on > to && e.category !== "SALDO_AWAL") continue;
    cash.after += e.amount;
    if (e.category === "SALDO_AWAL" || (from && e.occurred_on < from)) { cash.before += e.amount; continue; }
    if (e.category === "PEMASUKAN") { cash.income += e.amount; const k = e.incomes?.source ?? "Lainnya"; incomes.set(k, (incomes.get(k) ?? 0) + e.amount); continue; }
    cash[e.category === "REIMBURSE" ? "reimburse" : "direct"] -= e.amount;
    for (const a of e.ledger_allocations) teams.set(a.team_id, (teams.get(a.team_id) ?? 0) - a.amount);
    const t = e.payments!.transactions, old = spends.get(t.id);
    // Tanggal yang dipakai adalah pembayaran terakhir, karena yang sebelumnya sudah dibalik.
    spends.set(t.id, { id: t.id, code: t.code, paid_on: e.reverses_id && old ? old.paid_on : e.occurred_on, amount: (old?.amount ?? 0) - e.amount });
  }
  // Pembayaran yang dibalik dalam rentang yang sama saling menghapus, jadi tidak perlu dilaporkan.
  for (const [id, s] of spends) if (s.amount === 0) { spends.delete(id); voided++; }
  return { cash, voided, teams, incomes: [...incomes].filter(([, n]) => n !== 0), spends: [...spends.values()].sort((a, b) => a.paid_on.localeCompare(b.paid_on) || a.code.localeCompare(b.code)) };
}
