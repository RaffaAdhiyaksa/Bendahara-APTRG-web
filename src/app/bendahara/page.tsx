import { ArrowRight, Download, Plus } from "lucide-react";
import Link from "next/link";
import { PushCard } from "@/components/push";
import { RefreshOnReturn } from "@/components/refresh";
import { buttonClass, Card, cx, Empty, Notice, PageTitle } from "@/components/ui";
import { budgetForecast, daysBetween, type Pace, rupiah, STORAGE_LIMIT, STORAGE_WARN, type StorageUsage, wibDate } from "@/lib/domain";
import { getConnection } from "@/server/google/connection";
import { must } from "@/server/http";
import { pushKey } from "@/server/push";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

type Summary = {
  period: string; opening: number; income: number; reimburse: number; direct: number; cash: number; owed: number; owed_count: number; available: number;
  queue: { tinjau: number; bayar: number; rekonsiliasi: number; revisi: number };
  teams: { id: string; name: string; budget: number; spent: number; committed: number }[]; purposes: { purpose: string; amount: number; count: number }[];
};
export default async function Page() {
  const staff = await requireStaffPage();
  const db = await sessionClient();
  const [s, google, usage, settings, opened, backup, any, pace]: [Summary, unknown, StorageUsage, { treasurer_wa: string | null; late_policy: string | null }, unknown[], { at: string }[], { first_submitted_at: string }[], Pace[]] = await Promise.all([
    must(db.rpc("dashboard_summary")), getConnection(), must(db.rpc("storage_usage")), must(db.from("settings").select("treasurer_wa, late_policy").single()),
    must(db.from("audit_log").select("id").eq("action", "SALDO_AWAL").limit(1)), must(db.from("audit_log").select("at").eq("action", "EKSPOR_XLSX").eq("detail->>semua", "true").order("id", { ascending: false }).limit(1)),
    must(db.from("transactions").select("first_submitted_at").order("first_submitted_at").limit(1)), must(db.rpc("budget_pace")),
  ]);
  const can = (p: string) => staff.permissions.includes(p);
  const setup = [
    can("anggaran") && !opened.length && ["Isi saldo awal sesuai rekening", "/bendahara/kas"], can("anggaran") && s.teams.every((t) => !t.budget) && ["Isi anggaran tiap tim", "/bendahara/kas"],
    can("konfigurasi") && !settings.treasurer_wa && ["Isi nomor WhatsApp bendahara", "/bendahara/pengaturan"], can("konfigurasi") && !settings.late_policy && ["Tulis kebijakan keterlambatan", "/bendahara/pengaturan"],
  ].filter((x) => !!x) as [string, string][];
  // Paket database gratis tidak punya cadangan otomatis, jadi unduhan mingguan adalah cadangannya.
  const since = backup[0]?.at ?? any[0]?.first_submitted_at, stale = staff.role !== "LIHAT" && !!since && daysBetween(wibDate(new Date(since)), wibDate()) >= 7;
  const todo = [
    { n: s.queue.tinjau, label: "menunggu ditinjau", tab: "tinjau", who: "tinjau" }, { n: s.queue.bayar, label: "siap dibayar", tab: "bayar", who: "bayar" },
    { n: s.queue.rekonsiliasi, label: "perlu rekonsiliasi", tab: "rekonsiliasi", who: "rekonsiliasi" },
  ].sort((a, b) => Number(staff.permissions.includes(b.who)) - Number(staff.permissions.includes(a.who)));
  const rows: [string, number, string?][] = [["Saldo awal", s.opening], ["Pemasukan terverifikasi", s.income, "+"], ["Reimburse dibayar", s.reimburse, "−"], ["Pembelian langsung", s.direct, "−"]];
  return (
    <>
      <RefreshOnReturn />
      <PageTitle sub={`Periode ${s.period}`} action={staff.permissions.includes("catat") && <Link href="/bendahara/catat" className={buttonClass()}><Plus size={18} aria-hidden />Catat transaksi</Link>}>Beranda</PageTitle>
      <div className="space-y-5">
        {staff.role === "LIHAT" && <Notice tone="info">Akunmu hanya untuk melihat. Persetujuan dan pembayaran dikerjakan bendahara.</Notice>}
        {usage.bytes >= STORAGE_LIMIT * STORAGE_WARN && <Notice tone="buruk" title="Penyimpanan bukti hampir penuh">Sudah terpakai {Math.round((usage.bytes / STORAGE_LIMIT) * 100)}%. Hubungi pengelola web sebelum unggahan baru ditolak.</Notice>}
        <ul className="grid gap-3 sm:grid-cols-3">
          {todo.map((t) => <li key={t.tab}><Link href={`/bendahara/pengajuan?tab=${t.tab}`} className={cx("flex min-h-16 items-center gap-3 rounded-2xl border bg-surface px-4 py-3 transition-colors hover:border-ink", t.n ? "border-ink" : "border-line text-body")}><span className="tabular font-display text-3xl font-bold">{t.n}</span><span className="text-sm font-semibold">{t.label}</span></Link></li>)}
        </ul>
        {setup.length > 0 && <Card title="Siapkan dulu"><ul className="divide-y divide-line">{setup.map(([l, href]) => <li key={l}><Link href={href} className="flex min-h-12 items-center justify-between gap-3 text-sm font-semibold underline-offset-4 hover:underline">{l}<ArrowRight size={18} aria-hidden /></Link></li>)}</ul></Card>}
        {staff.role !== "LIHAT" && <PushCard publicKey={pushKey()} staff quiet />}
        {stale && <Notice tone="tunggu" title="Waktunya unduh cadangan"><p>{backup[0] ? `Unduhan Excel lengkap terakhir ${daysBetween(wibDate(new Date(since)), wibDate())} hari lalu.` : "Belum pernah ada unduhan Excel lengkap."} Simpan seminggu sekali supaya datanya tetap ada walau web bermasalah.</p><a href="/api/bendahara/ekspor?format=xlsx" download className={buttonClass("garis", "mt-3")}><Download size={18} aria-hidden />Unduh Excel</a></Notice>}
        <section aria-labelledby="kas" className="grid overflow-hidden rounded-2xl bg-ink text-white md:grid-cols-2">
          <div className="flex flex-col justify-between gap-6 p-6 sm:p-7">
            <div><h2 id="kas" className="text-base font-semibold text-white/80">Saldo tersedia</h2><p className="tabular mt-1 break-words font-display text-4xl font-bold" data-testid="tersedia">{rupiah(s.available)}</p><p className="mt-2 text-sm text-white/75">Saldo kas dikurangi tagihan yang sudah disetujui.</p></div>
            <Link href="/bendahara/kas" className="inline-flex min-h-11 items-center self-start font-semibold underline underline-offset-4">Lihat buku kas</Link>
          </div>
          <dl className="tabular space-y-2.5 border-t border-white/15 p-6 text-sm sm:p-7 md:border-l md:border-t-0">
            {rows.map(([k, v, sign]) => <div key={k} className="flex justify-between gap-4"><dt className="text-white/80">{k}</dt><dd className="shrink-0 whitespace-nowrap">{sign ? `${sign} ` : ""}{rupiah(v)}</dd></div>)}
            <div className="flex justify-between gap-4 border-t border-white/25 pt-2.5 text-base font-bold"><dt>Saldo kas</dt><dd data-testid="kas">{rupiah(s.cash)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-white/80">Tagihan belum dibayar ({s.owed_count})</dt><dd className="shrink-0 whitespace-nowrap">− {rupiah(s.owed)}</dd></div>
          </dl>
        </section>
        <Card title="Anggaran per tim" action={<p className="flex flex-wrap gap-4 text-xs text-body" aria-hidden><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-primary" />Dibayar</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#e39aa0]" />Disetujui, belum dibayar</span></p>}>
          <ul className="divide-y divide-line">
            {s.teams.map((t) => {
              const used = t.spent + t.committed, base = Math.max(t.budget, used, 1), left = t.budget - used, soon = t.budget > 0 ? budgetForecast(left, pace.find((p) => p.id === t.id)) : null;
              return (
                <li key={t.id} className="relative py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <Link href={`/bendahara/riwayat?team=${t.id}`} className="font-semibold underline-offset-4 after:absolute after:inset-0 hover:underline">{t.name}</Link>
                    <span className="tabular text-sm"><strong>{rupiah(t.spent)}</strong><span className="text-body">{t.budget ? ` dari ${rupiah(t.budget)}` : ", anggaran belum diisi"}</span></span>
                  </div>
                  <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded bg-line" aria-hidden>{t.spent > 0 && <span className="rounded-r bg-primary" style={{ width: `${(t.spent / base) * 100}%` }} />}{t.committed > 0 && <span className="rounded-r bg-[#e39aa0]" style={{ width: `${(t.committed / base) * 100}%` }} />}</div>
                  {(t.committed > 0 || t.budget > 0) && <p className="tabular mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-body"><span>{t.committed > 0 && `Disetujui, belum dibayar ${rupiah(t.committed)}`}</span>{t.budget > 0 && <span className={left < 0 ? "font-semibold text-primary-dark" : ""}>{left < 0 ? `Lewat anggaran ${rupiah(-left)}` : `Sisa ${rupiah(left)}`}</span>}</p>}
                  {soon && <p className={cx("mt-1 text-xs", soon.days <= 30 ? "font-semibold text-primary-dark" : "text-body")}>{soon.days < 1 ? "Dengan laju belanja sekarang, anggarannya habis hari ini." : `Dengan laju belanja sekarang, anggarannya habis sekitar ${soon.label}.`}</p>}
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Pengeluaran per kebutuhan">
          {s.purposes.length ? <ul className="divide-y divide-line">{s.purposes.map((p) => <li key={p.purpose} className="relative flex justify-between gap-4 py-3 text-sm first:pt-0 last:pb-0"><Link href={`/bendahara/riwayat?purpose=${encodeURIComponent(p.purpose)}`} className="min-w-0 break-words font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">{p.purpose}<span className="block text-body">{p.count} transaksi</span></Link><span className="tabular shrink-0 font-bold">{rupiah(p.amount)}</span></li>)}</ul>
            : <Empty title="Belum ada pengeluaran">Kebutuhan muncul di sini setelah ada pembayaran yang terkonfirmasi.</Empty>}
        </Card>
        {!google && staff.role !== "LIHAT" && <p className="px-1 text-sm text-body">Data tersimpan di aplikasi ini dan belum disalin ke Google Sheets. <Link href="/bendahara/integrasi" className="font-semibold underline underline-offset-4">Buka Integrasi</Link></p>}
      </div>
    </>
  );
}
