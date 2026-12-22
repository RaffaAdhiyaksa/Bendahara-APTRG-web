import type { Metadata } from "next";
import Link from "next/link";
import { RefreshOnReturn } from "@/components/refresh";
import { Pager, TransactionList } from "@/components/transactions";
import { Card, cx, PageTitle } from "@/components/ui";
import { filterSchema, type ListResult } from "@/server/filters";
import { rupiah } from "@/lib/domain";
import { must } from "@/server/http";
import { requireStaffPage } from "@/server/staff";
import { sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Pengajuan" };
const TABS = [["tinjau", "Perlu ditinjau"], ["bayar", "Siap dibayar"], ["rekonsiliasi", "Rekonsiliasi"], ["revisi", "Menunggu revisi"]] as const;
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const staff = await requireStaffPage();
  const sp = await searchParams;
  const { queue = staff.permissions.includes("tinjau") ? "tinjau" : "bayar", page } = filterSchema.parse({ queue: sp.tab, page: sp.page });
  const db = await sessionClient();
  const [list, summary]: [ListResult, { queue: Record<string, number> }] = await Promise.all([must(db.rpc("list_transactions", { p: { queue, page } })), must(db.rpc("dashboard_summary"))]);
  return (
    <>
      <RefreshOnReturn />
      <PageTitle sub={`Yang paling lama menunggu ada di atas.${list.count ? ` Total antrean ini ${rupiah(list.sum)}.` : ""}`}>Pengajuan</PageTitle>
      <nav aria-label="Antrean" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {TABS.map(([k, l]) => <Link key={k} href={`?tab=${k}`} aria-current={k === queue ? "page" : undefined} className={cx("inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold", k === queue ? "border-ink bg-ink text-white" : "border-edge bg-surface")}>{l}<span className="tabular ml-1.5">({summary.queue[k] ?? 0})</span></Link>)}
      </nav>
      <Card className="!p-3 sm:!p-4"><TransactionList list={list} queue emptyTitle="Antrean ini kosong" emptyText="Tidak ada yang perlu dikerjakan di sini." /></Card>
      <Pager list={list} href={(p) => `?tab=${queue}&page=${p}`} />
    </>
  );
}
