import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { daysBetween, KIND, PAYMENT, REVIEW, rupiah, tanggal, wibDate } from "@/lib/domain";
import type { ListResult, ListRow } from "@/server/filters";
import { Badge, buttonClass, Empty, LateBadge } from "./ui";

export function StatusBadges({ r }: { r: Pick<ListRow, "review_status" | "payment_status" | "is_late"> }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge tone={REVIEW[r.review_status]!.tone}>{REVIEW[r.review_status]!.label}</Badge>
      {r.review_status === "DISETUJUI" && <Badge tone={PAYMENT[r.payment_status]!.tone}>{PAYMENT[r.payment_status]!.label}</Badge>}
      {r.is_late && <LateBadge />}
    </span>
  );
}
const age = (iso: string) => { const d = daysBetween(wibDate(new Date(iso)), wibDate()); return d === 0 ? "Masuk hari ini" : `Menunggu ${d} hari`; };

/** Tabel di layar lebar, daftar ringkas yang bisa dibuka di HP. */
export function TransactionList({ list, queue, share, emptyTitle, emptyText }: { list: ListResult; queue?: boolean; share?: boolean; emptyTitle: string; emptyText?: string }) {
  if (!list.rows.length) return <Empty title={emptyTitle}>{emptyText}</Empty>;
  return (
    <>
      <table className="hidden w-full text-left text-sm lg:table">
        <thead><tr className="border-b border-line text-body">{["Kode", "Pembeli dan kebutuhan", "Tim", "Tanggal beli", queue ? "Antrean" : "Tanggal bayar", "Status"].map((h) => <th key={h} scope="col" className="px-3 py-3 font-semibold">{h}</th>)}<th scope="col" className="px-3 py-3 text-right font-semibold">{share ? "Porsi tim" : "Nominal"}</th></tr></thead>
        <tbody>
          {list.rows.map((r) => (
            <tr key={r.id} className="relative border-b border-line align-top transition-colors last:border-0 focus-within:bg-canvas hover:bg-canvas">
              <td className="px-3 py-3.5"><Link href={`/bendahara/transaksi/${r.id}`} className="tabular whitespace-nowrap font-bold underline-offset-4 after:absolute after:inset-0 hover:underline">{r.code}</Link><span className="block text-body">{KIND[r.kind]}</span></td>
              <td className="max-w-60 px-3 py-3.5"><span className="block font-semibold">{r.buyer_name}</span><span className="line-clamp-2 text-body">{r.purpose}</span></td>
              <td className="max-w-44 px-3 py-3.5">{r.teams}</td>
              <td className="tabular whitespace-nowrap px-3 py-3.5">{tanggal(r.purchase_date)}</td>
              <td className="tabular px-3 py-3.5">{queue ? <>{age(r.first_submitted_at)}{r.claimed_by_name && <span className="block text-body">Diproses {r.claimed_by_name}</span>}</> : r.paid_on ? tanggal(r.paid_on) : "-"}</td>
              <td className="px-3 py-3.5"><StatusBadges r={r} /></td>
              <td className="tabular whitespace-nowrap px-3 py-3.5 text-right font-bold">{rupiah(r.amount)}{share && r.amount !== r.total && <span className="block font-normal text-body">dari {rupiah(r.total)}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-line lg:hidden">
        {list.rows.map((r) => (
          <li key={r.id}>
            <details className="group">
              <summary className="flex min-h-11 list-none items-start justify-between gap-3 px-1 py-3.5 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0"><span className="tabular flex flex-wrap items-baseline gap-x-2"><span className="text-lg font-bold">{rupiah(r.amount)}</span><span className="text-sm text-body">{r.code}</span></span><span className="mb-1.5 block truncate text-sm">{r.buyer_name}, {tanggal(r.purchase_date)}</span><StatusBadges r={r} /></span>
                <ChevronRight size={20} aria-hidden className="mt-1 shrink-0 transition-transform group-open:rotate-90" />
              </summary>
              <div className="masuk space-y-1 px-1 pb-4 text-sm">
                <p className="font-semibold">{KIND[r.kind]}, {r.purpose}</p><p className="text-body">{r.teams}{share && r.amount !== r.total && `, porsi dari ${rupiah(r.total)}`}</p>
                <p className="tabular text-body">{queue ? age(r.first_submitted_at) : r.paid_on ? `Dibayar ${tanggal(r.paid_on)}` : "Belum ada tanggal bayar"}{queue && r.claimed_by_name && `, diproses ${r.claimed_by_name}`}</p>
                <Link href={`/bendahara/transaksi/${r.id}`} className={buttonClass("garis", "mt-2 w-full")}>Buka detail</Link>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}
export function Pager({ list, href }: { list: ListResult; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(list.count / list.size));
  if (pages === 1) return null;
  return (
    <nav aria-label="Halaman" className="mt-4 flex items-center justify-between gap-3 text-sm">
      {list.page > 1 ? <Link className={buttonClass("garis")} href={href(list.page - 1)}>Sebelumnya</Link> : <span />}
      <span className="tabular">Halaman {list.page} dari {pages}</span>
      {list.page < pages ? <Link className={buttonClass("garis")} href={href(list.page + 1)}>Berikutnya</Link> : <span />}
    </nav>
  );
}
