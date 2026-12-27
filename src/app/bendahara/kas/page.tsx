import { Download, FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionDialog } from "@/components/staff-client";
import { Badge, buttonClass, Card, Empty, PageTitle } from "@/components/ui";
import { CATEGORY, INCOME, rupiah, tanggal, waktu, wibDate } from "@/lib/domain";
import { must } from "@/server/http";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Kas dan anggaran" };
type Entry = { id: string; category: string; amount: number; occurred_on: string; reverses_id: string | null; reason: string | null; payments: { transactions: { id: string; code: string; buyer_name: string } } | null; incomes: { source: string } | null };

export default async function Page() {
  const staff = await requireStaffPage();
  const can = staff.permissions.includes("anggaran");
  const db = await sessionClient();
  const { id: period } = await must(db.from("periods").select("id").eq("active", true).single());
  const [s, incomes, budgets, ledger, history] = await Promise.all([
    must(db.rpc("dashboard_summary")) as Promise<{ cash: number; opening: number; teams: { id: string; name: string; budget: number }[] }>,
    must(db.from("incomes").select("*").eq("period_id", period).order("created_at", { ascending: false }).limit(200)),
    must(db.from("budgets").select("amount").eq("period_id", period)),
    must(db.from("ledger_entries").select("*, payments(transactions(id, code, buyer_name)), incomes(source)").eq("period_id", period).order("created_at", { ascending: false }).limit(100)) as unknown as Promise<Entry[]>,
    must(db.from("audit_log").select("id, at, actor_label, entity_id, detail").eq("entity", "anggaran").like("entity_id", `${period}:%`).order("id", { ascending: false }).limit(20)),
  ]);
  const teamName = (key: string) => s.teams.find((t) => t.id === key.split(":")[1])?.name ?? key;
  return (
    <>
      <PageTitle sub={<>Saldo kas sekarang <strong className="tabular text-ink">{rupiah(s.cash)}</strong>. Anggaran adalah batas rencana, bukan uang kas.</>} action={<div className="flex flex-wrap gap-2"><Link href="/bendahara/lpj" className={buttonClass("garis")}><FileText size={18} aria-hidden />Buat LPJ</Link><a href="/api/bendahara/ekspor?format=kas" className={buttonClass("garis")} download><Download size={18} aria-hidden />Unduh laporan kas</a></div>}>Kas dan anggaran</PageTitle>
      <div className="space-y-5">
        <Card title="Saldo awal periode" action={can && <ActionDialog action="opening" label="Ubah" title="Saldo awal" description="Perubahan dicatat lewat jurnal pembalik. Angka lama tidak dihapus." fields={[{ name: "p_amount", label: "Saldo awal", type: "money", value: s.opening }, { name: "p_reason", label: "Dasar angka", type: "textarea", hint: "Contoh: saldo rekening saat serah terima." }]} />}>
          <p className="tabular font-display text-2xl font-bold">{rupiah(s.opening)}</p>
        </Card>
        <Card title="Pemasukan" action={can && <ActionDialog action="income" label="Catat pemasukan" title="Catat pemasukan" description="Kas baru bertambah setelah pemasukan diverifikasi. Centang di bawah kalau uangnya sudah kamu lihat di mutasi, jadi tidak perlu diverifikasi lagi." wrap="p" withId variant="utama" fields={[
          { name: "amount", label: "Nominal", type: "money" }, { name: "received_on", label: "Tanggal masuk", type: "date", value: wibDate(), max: wibDate() }, { name: "source", label: "Sumber", hint: "Contoh: dana fakultas, iuran anggota." }, { name: "reference", label: "Nomor referensi", optional: true }, { name: "note", label: "Catatan", optional: true },
          { name: "verify", label: "Uangnya sudah terlihat di rekening", type: "checkbox", value: false }]} />}>
          {incomes.length ? <ul className="divide-y divide-line">{incomes.map((i) => { const { tone, label } = INCOME[i.status]!; return (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0"><div className="min-w-0"><p className="tabular font-bold">{rupiah(i.amount)}</p><p className="break-words text-sm">{i.source}, {tanggal(i.received_on)}{i.reference && `, ref ${i.reference}`}</p></div>
              <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge>
                {can && i.status === "MENUNGGU" && <ActionDialog action="decideIncome" label="Verifikasi" title={`Verifikasi ${rupiah(i.amount)}?`} description="Pastikan uangnya sudah terlihat di mutasi bank." args={{ p_id: i.id, p_decision: "VERIFIKASI" }} submit="Verifikasi" />}
                {can && i.status !== "DIBATALKAN" && <ActionDialog action="decideIncome" label="Batalkan" title="Batalkan pemasukan?" args={{ p_id: i.id, p_decision: "BATALKAN" }} fields={[{ name: "p_reason", label: "Alasan", type: "textarea" }]} submit="Batalkan" variant="halus" />}</div></li>); })}</ul>
            : <Empty title="Belum ada pemasukan">Catat dana masuk supaya saldo kas sesuai rekening.</Empty>}
        </Card>
        <Card title="Anggaran per tim" action={<div className="flex flex-wrap items-center gap-3"><p className="tabular text-sm">Total <strong>{rupiah(budgets.reduce((n, b) => n + b.amount, 0))}</strong></p>
          {can && <ActionDialog action="budgets" label="Isi semua" title="Anggaran semua tim" description="Yang angkanya tidak kamu ubah tidak ikut dicatat." fields={[...s.teams.map((t) => ({ name: t.id, label: t.name, type: "money" as const, value: t.budget })), { name: "p_reason", label: "Alasan", type: "textarea", hint: "Contoh: hasil rapat anggaran awal kepengurusan." }]} />}</div>}>
          <ul className="divide-y divide-line">{s.teams.map((t) => <li key={t.id} className="flex min-h-14 items-center justify-between gap-3 py-1.5"><span className="font-semibold">{t.name}</span><span className="flex items-center gap-2"><span className="tabular text-sm">{rupiah(t.budget)}</span>{can && <ActionDialog action="budget" label={<>Ubah<span className="sr-only"> anggaran {t.name}</span></>} title={`Anggaran ${t.name}`} args={{ p_team: t.id }} fields={[{ name: "p_amount", label: "Anggaran periode ini", type: "money", value: t.budget }, { name: "p_reason", label: "Alasan", type: "textarea" }]} variant="halus" />}</span></li>)}</ul>
          {history.length > 0 && <details className="mt-3 text-sm"><summary className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Riwayat perubahan</summary><ul className="space-y-2.5">{history.map((h) => <li key={h.id}><span className="tabular">{teamName(h.entity_id)}: {rupiah(h.detail.lama)} menjadi {rupiah(h.detail.baru)}</span><span className="block text-body">{waktu(h.at)}, {h.actor_label}. {h.detail.alasan}</span></li>)}</ul></details>}
        </Card>
        <Card title="Buku kas">
          {ledger.length ? <ul className="divide-y divide-line text-sm">{ledger.map((e) => <li key={e.id} className="flex justify-between gap-4 py-3 first:pt-0"><span className="min-w-0"><span className="block font-semibold">{e.reverses_id ? "Pembalik: " : ""}{CATEGORY[e.category]}{e.payments && <> <Link className="tabular underline underline-offset-4" href={`/bendahara/transaksi/${e.payments.transactions.id}`}>{e.payments.transactions.code}</Link></>}</span><span className="break-words text-body">{tanggal(e.occurred_on)}{e.payments && `, ${e.payments.transactions.buyer_name}`}{e.incomes && `, ${e.incomes.source}`}{e.reason && `. ${e.reason}`}</span></span><span className={`tabular shrink-0 font-bold ${e.amount > 0 ? "text-good" : ""}`}>{e.amount > 0 ? "+" : "−"} {rupiah(Math.abs(e.amount))}</span></li>)}</ul>
            : <Empty title="Buku kas masih kosong">Mulai dari saldo awal periode.</Empty>}
          {ledger.length === 100 && <p className="mt-3 text-sm text-body">Menampilkan 100 catatan terbaru. Semuanya ada di laporan kas yang bisa diunduh di atas.</p>}
        </Card>
      </div>
    </>
  );
}
