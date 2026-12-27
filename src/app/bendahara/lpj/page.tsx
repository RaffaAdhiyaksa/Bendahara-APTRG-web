import type { Metadata } from "next";
import { Evidence, PrintGate } from "@/components/lpj";
import { Button, Empty, Field, Notice, PageTitle } from "@/components/ui";
import { FILE_KIND, KIND, rupiah, tanggal, wibDate } from "@/lib/domain";
import { filterSchema } from "@/server/filters";
import { must } from "@/server/http";
import { type Detail, loadBooks, loadDetails, recap } from "@/server/report";
import { requireStaffPage } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "LPJ" };
export const maxDuration = 60;
const HOUR = 3600;

/** Alamat foto dibuat sekaligus dan berlaku satu jam, cukup untuk memuat lalu mencetak. */
async function sources(files: Detail["files"]) {
  const paths = files.filter((f) => f.in_storage).map((f) => f.storage_path), signed = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 500) {
    const { data } = await serviceClient().storage.from("bukti").createSignedUrls(paths.slice(i, i + 500), HOUR);
    for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl);
  }
  return new Map(files.map((f) => [f.id, signed.get(f.storage_path) ?? `/api/bendahara/berkas/${f.id}`]));
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  await requireStaffPage();
  const q = await searchParams, { from, to } = filterSchema.parse(q), transfer = q.transfer === "1", flipped = !!from && !!to && from > to;
  const [{ summary: s, ledger }, people] = await Promise.all([
    loadBooks(), must((await sessionClient()).from("profiles").select("display_name, role").eq("active", true).in("role", ["B1", "B2"]).order("role")),
  ]);
  const r = recap(ledger, from, flipped ? undefined : to), details = new Map((await loadDetails(r.spends.map((x) => x.id))).map((d) => [d.id, d]));
  const kinds = ["NOTA", "INVOICE", ...(transfer ? ["BUKTI_BAYAR"] : [])];
  const rows = r.spends.map((x, i) => {
    const d = details.get(x.id)!, files = d.files.filter((f) => kinds.includes(f.kind)).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
    return { ...x, no: i + 1, d, files };
  });
  const src = await sources(rows.flatMap((x) => x.files)), spent = r.cash.reimburse + r.cash.direct;
  const range = from || to ? `${from ? tanggal(from) : "awal periode"} sampai ${to ? tanggal(to) : tanggal(wibDate())}` : `Periode ${s.period}, sampai ${tanggal(wibDate())}`;
  const cash: [string, number][] = [[from ? `Saldo per ${tanggal(from)}` : "Saldo awal", r.cash.before], ["Pemasukan", r.cash.income], ["Reimburse", -r.cash.reimburse], ["Pembelian langsung", -r.cash.direct]];
  const teams = s.teams.map((t) => ({ ...t, used: r.teams.get(t.id) ?? 0 })).filter((t) => t.used || t.budget);
  const th = "border-b border-ink px-2 py-1.5 font-semibold first:pl-0 last:pr-0", td = "border-b border-line px-2 py-1.5 first:pl-0 last:pr-0", num = "tabular whitespace-nowrap text-right";
  return (
    <>
      <div className="print:hidden">
        <PageTitle sub="Laporan kas, belanja per tim, dan semua foto nota yang diberi nomor. Yang masuk hanya pembayaran yang sudah tercatat di buku kas.">LPJ</PageTitle>
        <form className="mb-5 flex flex-wrap items-end gap-3">
          <Field label="Dari tanggal bayar" id="from"><input type="date" id="from" name="from" defaultValue={from} className="control tabular" /></Field>
          <Field label="Sampai" id="to"><input type="date" id="to" name="to" defaultValue={to} className="control tabular" /></Field>
          <label className="flex min-h-12 items-center gap-2.5 text-sm font-medium"><input type="checkbox" name="transfer" value="1" defaultChecked={transfer} className="h-5 w-5 accent-primary" />Sertakan bukti transfer</label>
          <Button type="submit" variant="garis">Tampilkan</Button>
        </form>
        {flipped && <div className="mb-5"><Notice tone="buruk">Tanggal awal lebih baru dari tanggal akhir, jadi batas akhirnya diabaikan.</Notice></div>}
        {transfer && <div className="mb-5"><Notice tone="tunggu">Bukti transfer biasanya memuat nomor rekening penerima. Bagikan PDF-nya hanya ke yang berhak.</Notice></div>}
      </div>
      <PrintGate key={`${from}${to}${transfer}`} total={rows.reduce((n, x) => n + x.files.length, 0)}>
        <article className="lpj space-y-8 rounded-2xl border border-line bg-surface p-5 text-sm sm:p-8 print:rounded-none print:border-0 print:p-0">
          <header className="border-b-2 border-primary pb-4">
            <h2 className="text-2xl font-bold">Laporan Pertanggungjawaban Keuangan</h2>
            <p className="mt-1 font-semibold">Aeromodelling and Payload Telemetry Research Group (APTRG), Telkom University</p>
            <p className="tabular mt-1 text-body">{range}. Dicetak {tanggal(wibDate())}.</p>
          </header>
          <section className="break-inside-avoid"><h3 className="mb-2 text-lg font-bold">1. Ringkasan kas</h3>
            <table className="w-full text-left"><tbody>{cash.map(([k, v]) => <tr key={k}><th scope="row" className={`${td} font-normal`}>{k}</th><td className={`${td} ${num}`}>{rupiah(v)}</td></tr>)}<tr className="font-bold"><th scope="row" className="py-2">{from || to ? "Saldo akhir" : "Saldo kas"}</th><td className={`py-2 ${num}`} data-testid="lpj-saldo">{rupiah(r.cash.after)}</td></tr></tbody></table>
          </section>
          {r.incomes.length > 0 && <section><h3 className="mb-2 text-lg font-bold">2. Sumber pemasukan</h3>
            <table className="w-full text-left"><tbody>{r.incomes.map(([k, v]) => <tr key={k}><th scope="row" className={`${td} break-words font-normal`}>{k}</th><td className={`${td} ${num}`}>{rupiah(v)}</td></tr>)}</tbody></table></section>}
          <section><h3 className="mb-2 text-lg font-bold">{r.incomes.length ? 3 : 2}. Belanja per tim</h3>
            <div role="region" aria-label="Tabel belanja per tim" tabIndex={0} className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th scope="col" className={th}>Tim</th><th scope="col" className={`${th} text-right`}>Belanja</th><th scope="col" className={`${th} text-right`}>Anggaran setahun</th></tr></thead>
              <tbody>{teams.map((t) => <tr key={t.id}><th scope="row" className={`${td} font-normal`}>{t.name}</th><td className={`${td} ${num}`}>{rupiah(t.used)}</td><td className={`${td} ${num}`}>{t.budget ? rupiah(t.budget) : "-"}</td></tr>)}</tbody>
              <tfoot><tr className="font-bold"><th scope="row" className="py-2">Jumlah</th><td className={`px-2 py-2 ${num}`}>{rupiah(teams.reduce((n, t) => n + t.used, 0))}</td><td className={`py-2 ${num}`}>{rupiah(teams.reduce((n, t) => n + t.budget, 0))}</td></tr></tfoot></table></div></section>
          <section><h3 className="mb-2 text-lg font-bold">{r.incomes.length ? 4 : 3}. Daftar transaksi</h3>
            {rows.length ? <div role="region" aria-label="Tabel transaksi" tabIndex={0} className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{["No", "Tanggal bayar", "Kode", "Pembeli dan kebutuhan", "Tim"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}<th scope="col" className={`${th} text-right`}>Dibayar</th></tr></thead>
              <tbody>{rows.map((x) => <tr key={x.id} className="break-inside-avoid align-top"><td className={`tabular ${td}`}>{x.no}</td><td className={`tabular whitespace-nowrap ${td}`}>{tanggal(x.paid_on)}</td><td className={`tabular whitespace-nowrap ${td}`}>{x.code}</td><td className={`break-words ${td}`}><span className="block font-semibold">{x.d.purpose}</span>{x.d.buyer_name}</td><td className={td}>{x.d.teams.map((t) => t.name).join(", ")}</td><td className={`${td} ${num}`}>{rupiah(x.amount)}</td></tr>)}</tbody>
              <tfoot><tr className="font-bold"><th scope="row" colSpan={5} className="py-2">Jumlah {rows.length} transaksi</th><td className={`py-2 ${num}`} data-testid="lpj-jumlah">{rupiah(spent)}</td></tr></tfoot></table></div> : <Empty title="Belum ada pembayaran di rentang ini" />}
            {r.voided > 0 && <p className="mt-2 text-xs text-body">{r.voided} pembayaran yang sudah dibalik penuh tidak ditampilkan karena tidak mengubah kas.</p>}
          </section>
          <section className="grid break-inside-avoid grid-cols-2 gap-8 pt-4 text-center sm:grid-cols-3">{[...people.map((p) => [`Bendahara ${p.role === "B1" ? 1 : 2}`, p.display_name]), ["Mengetahui, Ketua", ""]].map(([role, name], i) => <div key={i}><p>{role}</p><p className="mt-16 border-t border-ink pt-1 font-semibold">{name || <>&nbsp;</>}</p></div>)}</section>
          {rows.length > 0 && <section className="space-y-8 print:break-before-page"><h3 className="text-lg font-bold">Lampiran bukti</h3>
            {rows.map((x) => (
              <section key={x.id} aria-label={`Bukti nomor ${x.no}`} className="space-y-3 border-t border-ink pt-3">
                <div className="break-inside-avoid space-y-2 break-after-avoid">
                  <h4 className="tabular flex justify-between gap-4 font-bold"><span>{x.no}. {x.code}, {x.d.purpose}</span><span className="shrink-0">{rupiah(x.amount)}</span></h4>
                  <p className="text-body">{KIND[x.d.kind]} oleh {x.d.buyer_name}, dibeli {tanggal(x.d.purchase_date)}, dibayar {tanggal(x.paid_on)}.{x.amount !== x.d.total && ` Total nota ${rupiah(x.d.total)}.`}</p>
                  <ul className="tabular">{x.d.items.map((i) => <li key={i.position} className="flex justify-between gap-4"><span className="min-w-0 break-words">{i.name}, {Number(i.qty).toLocaleString("id-ID")} {i.unit} × {rupiah(i.unit_price)}</span><span className="shrink-0">{rupiah(i.subtotal)}</span></li>)}</ul>
                </div>
                <div className="grid grid-cols-2 items-start gap-4">{x.files.map((f, n) => <Evidence key={f.id} id={f.id} src={src.get(f.id)!} pdf={f.mime === "application/pdf"} label={`Bukti ${x.no}.${n + 1}, ${FILE_KIND[f.kind]}`} />)}</div>
              </section>))}</section>}
        </article>
      </PrintGate>
    </>
  );
}
