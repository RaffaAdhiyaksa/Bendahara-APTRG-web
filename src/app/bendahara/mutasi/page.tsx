import type { Metadata } from "next";
import Link from "next/link";
import { ImportMutations, MatchButton } from "@/components/mutations";
import { ActionDialog } from "@/components/staff-client";
import { Badge, Card, cx, Empty, PageTitle } from "@/components/ui";
import { rupiah, tanggal, type Tone } from "@/lib/domain";
import { must } from "@/server/http";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Mutasi bank" };
const STATUS: Record<string, [Tone, string]> = { BELUM_COCOK: ["tunggu", "Belum cocok"], AMBIGU: ["buruk", "Perlu dicek"], COCOK: ["baik", "Cocok"], DIABAIKAN: ["netral", "Diabaikan"] };
type M = { id: string; occurred_on: string; direction: string; amount: number; description: string; reference: string | null; status: string; note: string | null; payments: { transactions: { id: string; code: string } } | null; incomes: { source: string } | null };
export default async function Page({ searchParams }: { searchParams: Promise<{ semua?: string }> }) {
  const staff = await requireStaffPage();
  const can = staff.permissions.includes("rekonsiliasi"), all = (await searchParams).semua === "1";
  let q = (await sessionClient()).from("bank_mutations").select("*, payments(transactions(id, code)), incomes(source)").order("occurred_on", { ascending: false }).limit(200);
  if (!all) q = q.in("status", ["BELUM_COCOK", "AMBIGU"]);
  const list = (await must(q)) as unknown as M[];
  return (
    <>
      <PageTitle sub="Cocokkan rekening koran dengan pembayaran dan pemasukan yang sudah tercatat.">Mutasi bank</PageTitle>
      <div className="space-y-5">
        {can && <ImportMutations />}
        <Card title="Daftar mutasi" action={<nav aria-label="Tampilan mutasi" className="flex gap-1 text-sm">{[[false, "Perlu dicek", "?"], [true, "Semua", "?semua=1"]].map(([v, l, h]) => <Link key={String(l)} href={`/bendahara/mutasi${h}`} aria-current={v === all ? "page" : undefined} className={cx("inline-flex min-h-11 items-center rounded-full px-4 font-semibold", v === all && "bg-ink text-white")}>{l}</Link>)}</nav>}>
          {list.length ? <ul className="divide-y divide-line">{list.map((m) => { const [tone, label] = STATUS[m.status]!; return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0"><div className="min-w-0 flex-1 basis-60"><p className="tabular font-bold">{m.direction === "MASUK" ? "+" : "−"} {rupiah(m.amount)}</p><p className="tabular text-sm">{tanggal(m.occurred_on)}{m.reference && `, ref ${m.reference}`}</p><p className="break-words text-sm text-body">{m.description}{m.note && ` (${m.note})`}</p>
              {m.payments && <Link href={`/bendahara/transaksi/${m.payments.transactions.id}`} className="tabular text-sm font-semibold underline underline-offset-4">{m.payments.transactions.code}</Link>}{m.incomes && <p className="text-sm font-semibold">{m.incomes.source}</p>}</div>
              <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge>{can && (m.status === "COCOK" || m.status === "DIABAIKAN"
                ? <ActionDialog action="resolveMutation" label="Lepas" title="Lepas keputusan ini?" args={{ p_id: m.id, p_action: "LEPAS", p_target: null }} fields={[{ name: "p_note", label: "Alasan", type: "textarea" }]} submit="Lepas" variant="halus" />
                : <><MatchButton id={m.id} /><ActionDialog action="resolveMutation" label="Abaikan" title="Abaikan mutasi ini?" description="Contoh: biaya admin bulanan yang dicatat terpisah." args={{ p_id: m.id, p_action: "ABAIKAN", p_target: null }} fields={[{ name: "p_note", label: "Alasan", type: "textarea" }]} submit="Abaikan" variant="halus" /></>)}</div></li>); })}</ul>
            : <Empty title={all ? "Belum ada mutasi" : "Tidak ada mutasi yang perlu dicek"}>{can ? "Impor CSV dari bank untuk mulai mencocokkan." : "Bendahara 2 yang mengimpor mutasi."}</Empty>}
        </Card>
      </div>
    </>
  );
}
