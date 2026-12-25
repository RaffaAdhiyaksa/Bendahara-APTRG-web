import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pager, TransactionList } from "@/components/transactions";
import { Button, buttonClass, Card, cx, PageTitle } from "@/components/ui";
import { PAYMENT, REVIEW, rupiah } from "@/lib/domain";
import { type Filters, filterSchema, type ListResult } from "@/server/filters";
import { must } from "@/server/http";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Riwayat" };
const query = (f: Filters, change: Partial<Record<keyof Filters | "format", string | number | undefined>> = {}) =>
  new URLSearchParams(Object.entries({ ...f, page: undefined, ...change }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaffPage();
  const f = filterSchema.parse(await searchParams);
  delete f.queue;
  const db = await sessionClient();
  const [list, teams, periods]: [ListResult, { id: string; name: string }[], { id: string; label: string }[]] = await Promise.all([
    must(db.rpc("list_transactions", { p: f })), must(db.from("teams").select("id, name").order("position")), must(db.from("periods").select("id, label").order("id", { ascending: false })),
  ]);
  const extra = [f.period, f.from, f.to, f.team, f.purpose, f.review, f.payment, f.late].filter(Boolean).length;
  const label = "mb-1 block text-sm font-semibold";
  return (
    <>
      <PageTitle sub="Excel punya kolom yang sama dengan spreadsheet, tanpa transaksi yang ditolak atau dibatalkan." action={<div className="flex flex-wrap gap-2"><a href={`/api/bendahara/ekspor?${query(f, { format: "xlsx" })}`} className={buttonClass("garis")} download><Download size={18} aria-hidden />Unduh Excel</a><a href={`/api/bendahara/ekspor?${query(f)}`} className={buttonClass("halus")} download>CSV</a></div>}>Riwayat</PageTitle>
      <nav aria-label="Jenis riwayat" className="mb-4 inline-flex rounded-full border border-edge bg-surface p-1">
        {([[undefined, "Semua"], ["REIMBURSE", "Reimburse"], ["LANGSUNG", "Langsung"]] as const).map(([k, l]) => <Link key={l} href={`?${query(f, { kind: k })}`} aria-current={f.kind === k ? "page" : undefined} className={cx("inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold sm:px-5", f.kind === k && "bg-ink text-white")}>{l}</Link>)}
      </nav>
      <form method="get" className="mb-4 rounded-2xl border border-line bg-surface p-4">
        {f.kind && <input type="hidden" name="kind" value={f.kind} />}
        <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1 basis-52"><label htmlFor="q" className={label}>Cari kode, pembeli, kebutuhan, atau barang</label><input id="q" name="q" type="search" defaultValue={f.q} className="control" /></div><Button type="submit" variant="gelap">Terapkan</Button></div>
        <details className="mt-3" open={extra > 0}>
          <summary className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Filter lain{extra > 0 && ` (${extra} aktif)`}</summary>
          <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><label htmlFor="period" className={label}>Periode</label><select id="period" name="period" defaultValue={f.period ?? ""} className="control"><option value="">Semua periode</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
            <div><label htmlFor="team" className={label}>Tim</label><select id="team" name="team" defaultValue={f.team ?? ""} className="control"><option value="">Semua tim</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div><label htmlFor="purpose" className={label}>Kebutuhan</label><input id="purpose" name="purpose" defaultValue={f.purpose} className="control" /></div>
            <div><label htmlFor="review" className={label}>Status tinjau</label><select id="review" name="review" defaultValue={f.review ?? ""} className="control"><option value="">Semua status</option>{Object.entries(REVIEW).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></div>
            <div><label htmlFor="payment" className={label}>Status bayar</label><select id="payment" name="payment" defaultValue={f.payment ?? ""} className="control"><option value="">Semua status</option>{Object.entries(PAYMENT).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></div>
            <div><label htmlFor="date_field" className={label}>Jenis tanggal</label><select id="date_field" name="date_field" defaultValue={f.date_field ?? "purchase"} className="control"><option value="purchase">Tanggal beli</option><option value="submitted">Tanggal pengajuan</option><option value="paid">Tanggal bayar</option></select></div>
            <div><label htmlFor="from" className={label}>Dari</label><input id="from" name="from" type="date" defaultValue={f.from} className="control" /></div>
            <div><label htmlFor="to" className={label}>Sampai</label><input id="to" name="to" type="date" defaultValue={f.to} className="control" /></div>
            <div><label htmlFor="late" className={label}>Keterlambatan</label><select id="late" name="late" defaultValue={f.late ?? ""} className="control"><option value="">Semua</option><option value="true">Terlambat</option><option value="false">Tepat waktu</option></select></div>
          </div>
          <Link href="/bendahara/riwayat" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Hapus semua filter</Link>
        </details>
      </form>
      <p className="tabular mb-3 text-sm"><strong>{list.count}</strong> transaksi, total <strong>{rupiah(list.sum)}</strong>{f.team && " (porsi tim ini saja)"}, sudah dibayar <strong>{rupiah(list.paid)}</strong>.{list.void > 0 && ` Total tidak menghitung ${list.void} yang ditolak atau dibatalkan.`}</p>
      <Card className="!p-3 sm:!p-4"><TransactionList list={list} share={!!f.team} emptyTitle="Tidak ada transaksi yang cocok" emptyText="Ubah kata kunci atau hapus filternya." /></Card>
      <Pager list={list} href={(p) => `?${query(f, { page: p })}`} />
    </>
  );
}
