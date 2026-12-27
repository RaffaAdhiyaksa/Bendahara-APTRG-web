import { ArrowLeft, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { NotifyButton } from "@/components/notify";
import { ReadNotaButton } from "@/components/nota";
import { PaymentPanel } from "@/components/payment";
import { Proofs } from "@/components/proofs";
import { ActionDialog } from "@/components/staff-client";
import { StatusBadges } from "@/components/transactions";
import { Badge, buttonClass, Card, Notice, PageTitle } from "@/components/ui";
import { ACTION, compareNota, FILE_KIND, ISSUE, KIND, type NotaReading, rupiah, SYNC, tanggal, waktu } from "@/lib/domain";
import { trackingCode, uuid } from "@/lib/schema";
import type { ListResult } from "@/server/filters";
import { getConnection } from "@/server/google/connection";
import { must } from "@/server/http";
import { notaReady } from "@/server/nota";
import { requireStaffPage } from "@/server/staff";
import { serviceClient, sessionClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Detail transaksi" };
type Item = { id?: string; name: string; qty: number | string; unit: string; unit_price: number; subtotal?: number; receipt_file_id: string };
type Tx = {
  id: string; code: string; kind: string; version: number; buyer_name: string; contact_wa: string | null; purpose: string; purchase_date: string; first_submitted_at: string; is_late: boolean; late_reason: string | null;
  total: number; review_status: string; review_reason: string | null; payment_status: string; payment_mode: string | null; claimed_by: string | null; claimed_by_name: string | null; created_by_name: string | null;
  recipient_bank: string | null; recipient_name: string | null; recipient_last4: string | null; fund_source: string | null; duplicate_note: string | null;
  items: Item[]; allocations: { team: string; amount: number }[]; files: { id: string; kind: string; name: string; mime: string; archived: boolean }[];
  payments: { id: string; method: string; amount: number; paid_on: string; reference: string | null; proof_file_id: string | null; proof_url: string | null; note: string | null; status: string; issues: string[]; resolution_reason: string | null; created_by_name: string }[];
  late_decision: { decision: string; amount: number | null; note: string } | null; similar: { id: string; code: string; buyer_name: string; purchase_date: string }[];
  versions: { version: number; at: string; snapshot: { total: number; purchase_date: string; purpose: string; recipient_bank: string | null; recipient_last4: string | null; items: Item[] } }[];
  timeline: { at: string; actor: string; action: string; detail: Record<string, unknown> }[]; sync: { status: string; synced_at: string | null; error: string | null } | null;
};
type Checks = { receipts: { id: string; code: string; buyer_name: string }[]; over_budget: { team: string; over: number }[] };
const FIX = ["Foto nota tidak terbaca, foto ulang.", "Harga atau jumlah barang tidak sama dengan nota.", "Screenshot ACC kapten belum jelas.", "Tim yang dipilih belum sesuai."];
const PAY: Record<string, string> = { TERKONFIRMASI: "Terkonfirmasi", PERLU_REKONSILIASI: "Perlu rekonsiliasi", DIBATALKAN: "Dibatalkan", DIBALIK: "Dibalik" };
/** Tautan resmi dari rumus kolom I di DASHBOARD_PEMBAYARAN_B1 (dibaca 22 Desember 2026). */
const formB1 = (t: Tx) => `https://docs.google.com/forms/d/e/1FAIpQLSeGxxtdfeiCJ52mG4fqAk-15dFK_1gL9lDBnGbX--3wl4jdog/viewform?${new URLSearchParams({ usp: "pp_url", "entry.735658453": t.code, "entry.554772738": t.buyer_name, "entry.664283681": String(t.total) })}`;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  const db = await sessionClient(), param = (await params).id;
  // Pesan WhatsApp dari pemohon membawa kode, bukan ID.
  const code = trackingCode.safeParse(param);
  if (code.success) {
    const { data } = await db.from("transactions").select("id").eq("code", code.data).maybeSingle();
    if (!data) notFound();
    redirect(`/bendahara/transaksi/${data.id}`);
  }
  const id = uuid.safeParse(param);
  if (!id.success) notFound();
  const queue = staff.permissions.includes("tinjau") ? "tinjau" : "bayar";
  const [t, checks, waiting, settings, google]: [Tx | null, Checks, ListResult, { form_b1_enabled: boolean }, unknown] = await Promise.all([
    must(db.rpc("get_transaction", { p_id: id.data })), must(db.rpc("transaction_checks", { p_id: id.data })), must(db.rpc("list_transactions", { p: { queue, after: id.data, size: 1 } })), must(serviceClient().from("settings").select("form_b1_enabled").single()), getConnection(),
  ]);
  if (!t) notFound();
  const can = (p: string) => staff.permissions.includes(p);
  const fileNo = new Map(t.files.filter((f) => f.kind === "NOTA").map((f, i) => [f.id, i + 1]));
  const args = { p_id: t.id, p_version: t.version };
  const reason = [{ name: "p_reason", label: "Alasan untuk pemohon", type: "textarea" as const }], fix = [{ ...reason[0]!, templates: FIX }];
  const twin = checks.receipts.length > 0, next = waiting.rows[0];
  // Kabar terakhir masih berlaku bila belum ada keputusan atau pembayaran baru sesudahnya. Lini masa terurut dari yang terbaru.
  const EVENTS = ["KABAR_DISIAPKAN", "DISETUJUI", "PERLU_REVISI", "DITOLAK", "DIBAYAR", "REKONSILIASI_TERIMA", "PEMBAYARAN_DIBALIK", "DIREVISI", "DIAJUKAN"];
  const latest = t.timeline.find((l) => EVENTS.includes(l.action)), told = latest?.action === "KABAR_DISIAPKAN" ? latest : null;
  const news = t.payment_status === "DIBAYAR" || ["PERLU_REVISI", "DITOLAK"].includes(t.review_status);
  const newAccount = t.timeline.some((l) => l.action === "DIREVISI" && l.detail.rekening_diganti === true);
  // Diajukan anggota atau berupa reimburse: ditinjau dulu, baru dibayar. Selain itu bendahara mencatatnya sendiri.
  const direct = t.kind === "LANGSUNG", request = !direct || !t.created_by_name;
  const openReview = request && t.review_status === "MENUNGGU", revising = request && t.review_status === "PERLU_REVISI";
  const tab = openReview ? "tinjau" : revising ? "revisi" : t.payment_status === "PERLU_REKONSILIASI" ? "rekonsiliasi" : t.review_status === "DISETUJUI" && ["BELUM_DIBAYAR", "DIPROSES"].includes(t.payment_status) ? "bayar" : null;
  const order = ["NOTA", "ACC_KAPTEN", "INVOICE", "BUKTI_BAYAR"];
  const proofs = [...t.files].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map((f) => ({ id: f.id, label: `${FILE_KIND[f.kind]}${fileNo.has(f.id) ? ` ${fileNo.get(f.id)}` : ""}`, image: f.mime.startsWith("image/"),
    items: t.items.filter((i) => i.receipt_file_id === f.id).map((i) => ({ name: i.name, detail: `${Number(i.qty).toLocaleString("id-ID")} ${i.unit} × ${rupiah(i.unit_price)}`, subtotal: i.subtotal! })) }));
  const undoable = request && t.review_status === "DISETUJUI" && t.payment_status === "BELUM_DIBAYAR";
  const mine = t.payment_status === "DIPROSES" && t.claimed_by === staff.id;
  // Pembanding dari foto nota, hanya selama masih bisa diputuskan.
  const notas = openReview || revising ? t.files.filter((f) => f.kind === "NOTA") : [];
  const readings = new Map((notas.length ? await must(serviceClient().from("files").select("id, reading").in("id", notas.map((f) => f.id))) : []).map((f) => [f.id as string, f.reading as NotaReading | null]));
  const known = notas.flatMap((f) => readings.get(f.id) ?? []), unread = notas.filter((f) => !readings.get(f.id) && f.mime.startsWith("image/")), seen = compareNota(known, t);
  const complete = known.length === notas.length && known.every((r) => r.readable), wrongTotal = complete && seen.total !== null && seen.total !== t.total;
  const doubt = t.payments.find((p) => p.status === "PERLU_REKONSILIASI"), paid = t.payments.find((p) => p.status === "TERKONFIRMASI");

  return (
    <>
      <Link href={tab ? `/bendahara/pengajuan?tab=${tab}` : "/bendahara/riwayat"} className="-mt-2 mb-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline"><ArrowLeft size={16} aria-hidden />{tab ? "Antrean pengajuan" : "Riwayat"}</Link>
      <PageTitle sub={`${KIND[t.kind]}, versi ${t.version}`} action={<StatusBadges r={t} />}>{t.code}</PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="order-2 min-w-0 space-y-5 lg:order-1">
          <Card title="Pembelian">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Data k="Pembeli">{t.buyer_name}</Data><Data k="Kebutuhan">{t.purpose}</Data>
              <Data k="Tanggal beli">{tanggal(t.purchase_date)}</Data><Data k="Dikirim pertama kali">{waktu(t.first_submitted_at)}</Data>
              {t.contact_wa && <Data k="WhatsApp"><a className="tabular font-semibold underline underline-offset-4" href={`https://wa.me/${t.contact_wa}`} target="_blank" rel="noopener noreferrer">+{t.contact_wa}</a></Data>}
              {t.recipient_bank && <Data k="Rekening tujuan">{t.recipient_bank} <span className="tabular">•••• {t.recipient_last4}</span>, {t.recipient_name}</Data>}
              {direct && request && <Data k="Cara bayar">Dibayar langsung oleh bendahara</Data>}
              {t.fund_source && <Data k="Sumber dana">{t.fund_source}</Data>}{t.created_by_name && <Data k="Dicatat oleh">{t.created_by_name}</Data>}
              {t.duplicate_note && <Data k="Catatan kemiripan">{t.duplicate_note}</Data>}
            </dl>
            {t.is_late && (
              <div className="mt-5 space-y-3"><Notice tone="tunggu" title="Diajukan setelah batas 5 hari">{t.late_reason}</Notice>
                {t.late_decision && <p className="text-sm"><strong>{t.late_decision.decision === "SANKSI" ? `Sanksi${t.late_decision.amount ? ` ${rupiah(t.late_decision.amount)}` : ""}` : "Tanpa sanksi"}.</strong> {t.late_decision.note}</p>}
                {can("tinjau") && <ActionDialog action="late" label={t.late_decision ? "Ubah keputusan" : "Putuskan sanksi"} title="Keputusan keterlambatan" description="Dicatat terpisah dan tidak mengubah kas maupun nominal reimburse." args={{ p_id: t.id }} fields={[
                  { name: "p_decision", label: "Keputusan", type: "select", options: [{ value: "TANPA_SANKSI", label: "Tanpa sanksi" }, { value: "SANKSI", label: "Kena sanksi" }] },
                  { name: "p_amount", label: "Nominal sanksi", type: "money", optional: true, hint: "Isi hanya bila kebijakannya sudah disepakati." }, { name: "p_note", label: "Dasar keputusan", type: "textarea" }]} />}
              </div>
            )}
          </Card>
          <Card title="Barang">
            <ul className="divide-y divide-line text-sm">{t.items.map((i) => <li key={i.id} className="flex justify-between gap-4 py-3 first:pt-0"><span className="min-w-0"><span className="block break-words font-semibold">{i.name}</span><span className="tabular text-body">{Number(i.qty).toLocaleString("id-ID")} {i.unit} × {rupiah(i.unit_price)}, nota {fileNo.get(i.receipt_file_id)}</span></span><span className="tabular shrink-0 font-semibold">{rupiah(i.subtotal!)}</span></li>)}</ul>
            <p className="tabular flex justify-between border-t border-ink pt-3 font-bold"><span>Total</span><span>{rupiah(t.total)}</span></p>
            <h3 className="mb-2 mt-6 text-sm font-bold">Beban per tim</h3>
            <ul className="tabular space-y-1.5 text-sm">{t.allocations.map((a) => <li key={a.team} className="flex justify-between gap-4"><span>{a.team}</span><span>{rupiah(a.amount)}</span></li>)}</ul>
          </Card>
          <Card title="Bukti">
            <Proofs files={proofs} />
          </Card>
          <Card title="Lini masa">
            <ol className="space-y-4 border-l-2 border-line pl-4 text-sm">{t.timeline.map((l, i) => <li key={i}><p className="font-semibold">{ACTION[l.action] ?? l.action}</p><p className="tabular text-body">{waktu(l.at)}, {l.actor}</p>{typeof l.detail.alasan === "string" && <p className="mt-1 break-words">{l.detail.alasan}</p>}</li>)}</ol>
            {t.versions.length > 1 && <details className="mt-5 text-sm"><summary className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Versi sebelumnya</summary>
              <ul className="space-y-4">{t.versions.slice(1).map((v) => <li key={v.version} className="rounded-xl bg-canvas p-4"><p className="tabular font-semibold">Versi {v.version}, {rupiah(v.snapshot.total)}, {waktu(v.at)}</p><p className="text-body">{v.snapshot.purpose}, dibeli {tanggal(v.snapshot.purchase_date)}{v.snapshot.recipient_bank && `, ${v.snapshot.recipient_bank} •••• ${v.snapshot.recipient_last4}`}</p><ul className="tabular mt-1.5">{v.snapshot.items.map((i, n) => <li key={n}>{i.name}, {i.qty} {i.unit} × {rupiah(i.unit_price)}</li>)}</ul></li>)}</ul></details>}
          </Card>
        </div>

        <div className="order-1 min-w-0 space-y-5 lg:sticky lg:top-6 lg:order-2">
          <Card>
            <p className="text-sm text-body">Total {request ? "yang diajukan" : "pembelian"}</p>
            <p className="tabular font-display text-3xl font-bold">{rupiah(t.total)}</p>
            {t.review_reason && <div className="mt-4"><Notice tone="tunggu" title="Catatan peninjau">{t.review_reason}</Notice></div>}
            {t.similar.length > 0 && <div className="mt-4"><Notice tone="tunggu" title="Mungkin ganda">Nominalnya sama dengan {t.similar.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link href={`/bendahara/transaksi/${s.id}`} className="font-semibold underline underline-offset-4">{s.code}</Link> ({s.buyer_name})</span>)}. Cek dulu sebelum menyetujui.</Notice></div>}
            {twin && <div className="mt-4"><Notice tone="buruk" title="Nota yang sama sudah dipakai">Berkas notanya persis sama dengan {checks.receipts.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link href={`/bendahara/transaksi/${s.id}`} className="font-semibold underline underline-offset-4">{s.code}</Link> ({s.buyer_name})</span>)}.</Notice></div>}
            {(wrongTotal || seen.dates.length > 0) && <div className="mt-4"><Notice tone="tunggu" title="Beda dengan foto nota"><ul>{wrongTotal && <li className="tabular">Total di nota {rupiah(seen.total!)}, yang diajukan {rupiah(t.total)}.</li>}{seen.dates.length > 0 && <li className="tabular">Tanggal di nota {seen.dates.map((d) => tanggal(d)).join(" dan ")}, yang diisi {tanggal(t.purchase_date)}.</li>}</ul>Dibaca otomatis dan bisa salah, jadi cek fotonya.</Notice></div>}
            {complete && seen.total === t.total && !seen.dates.length && <div className="mt-4"><Notice tone="baik">Total di foto nota terbaca sama. Tetap cek fotonya sebelum menyetujui.</Notice></div>}
            {known.some((r) => !r.readable) && <div className="mt-4"><Notice tone="tunggu">Ada nota yang tidak terbaca otomatis. Cek sendiri fotonya.</Notice></div>}
            {unread.length > 0 && notaReady() && can("tinjau") && <div className="mt-4"><ReadNotaButton files={unread.map((f) => f.id)} /></div>}
            {newAccount && t.payment_status !== "DIBAYAR" && <div className="mt-4"><Notice tone="tunggu" title="Nomor rekening diganti saat revisi">Pastikan ke pembeli lewat WhatsApp bahwa rekening •••• {t.recipient_last4} memang miliknya.</Notice></div>}
            {checks.over_budget.length > 0 && <div className="mt-4"><Notice tone="tunggu" title="Melewati anggaran bila disetujui"><ul>{checks.over_budget.map((b) => <li key={b.team} className="tabular">{b.team} lewat {rupiah(b.over)}</li>)}</ul></Notice></div>}
            {openReview && !can("tinjau") && <p className="mt-4 text-sm text-body">Menunggu ditinjau oleh bendahara yang berwenang.</p>}
            {revising && can("tinjau") && <p className="mt-4 text-sm text-body">Menunggu perbaikan dari pemohon. Kalau sudah jelas lewat chat, kamu bisa langsung memutuskan.</p>}
            {(openReview || revising) && can("tinjau") && (
              <div className="mt-5 grid gap-2">
                <ActionDialog action="review" label="Setujui" title={`Setujui ${rupiah(t.total)}?`} description="Pengajuan masuk antrean pembayaran. Kas belum berkurang sampai pembayaran dicatat." args={{ ...args, p_decision: "SETUJUI" }} fields={twin ? [{ name: "p_reason", label: "Kenapa nota yang sama boleh dipakai?", type: "textarea" }] : undefined} submit="Setujui" variant={revising ? "garis" : "utama"} className="w-full" />
                <ActionDialog action="review" label={revising ? "Ubah catatan revisi" : "Minta revisi"} title={revising ? "Ubah catatan revisi" : "Minta revisi"} description="Pemohon melihat alasan ini di halaman Cek Status." args={{ ...args, p_decision: "MINTA_REVISI" }} fields={fix} submit="Kirim permintaan" className="w-full" />
                <ActionDialog action="review" label="Tolak" title="Tolak pengajuan?" description="Pengajuan yang ditolak tidak bisa dibuka lagi." args={{ ...args, p_decision: "TOLAK" }} fields={reason} submit="Tolak" variant="bahaya" className="w-full" />
              </div>
            )}
            {t.review_status === "DISETUJUI" && t.payment_status === "BELUM_DIBAYAR" && (
              <div className="mt-5 grid gap-2">
                {can("bayar") ? <>
                  <ActionDialog action="claim" label={direct ? "Catat pembayaran" : "Proses pembayaran"} title="Ambil pembayaran ini?" description="Bendahara lain tidak bisa memprosesnya sampai kamu selesai atau melepasnya." args={{ p_id: t.id, p_mode: "MANDIRI" }} submit="Ambil" variant="utama" className="w-full" />
                  {settings.form_b1_enabled && !direct && <ActionDialog action="claim" label="Proses lewat form B1" title="Pakai form bukti transfer B1?" description="Bukti diisi di Google Form resmi, lalu hasilnya dibaca aplikasi. Jangan catat buktinya lagi di sini." args={{ p_id: t.id, p_mode: "FORM_B1" }} submit="Ambil" className="w-full" />}
                </> : <p className="text-sm text-body">Menunggu pembayaran oleh Bendahara 1.</p>}
                {undoable && can("tinjau") && <ActionDialog action="review" label="Tarik persetujuan" title="Tarik persetujuan?" description="Pengajuan kembali ke pemohon untuk direvisi." args={{ ...args, p_decision: "MINTA_REVISI" }} fields={reason} submit="Tarik" variant="halus" className="w-full" />}
              </div>
            )}
            {t.payment_status === "DIPROSES" && !mine && <div className="mt-4 space-y-3"><Notice tone="info">{t.claimed_by_name} sedang memproses pembayaran ini.</Notice>
              {can("bayar") && <ActionDialog action="release" label="Ambil alih" title="Lepas dari bendahara lain?" description={`Tanyakan dulu ke ${t.claimed_by_name} dan cek mutasi bank. Transfer mungkin sudah terkirim.`} args={{ p_id: t.id }} fields={[{ name: "p_reason", label: "Alasan", type: "textarea" }]} submit="Lepas" variant="bahaya" />}</div>}
          </Card>
          {request && !openReview && !mine && staff.permissions.length > 0 && (
            <Card title="Kabari pemohon">
              <p className="mb-3 text-sm text-body">{told ? `Pesan sudah disiapkan ${told.actor}, ${waktu(told.at)}.` : "Pesan dan link statusnya sudah terisi. Kamu tinggal menekan Kirim di WhatsApp."}</p>
              <NotifyButton id={t.id} hasWa={!!t.contact_wa} primary={news && !told} />
            </Card>
          )}
          {mine && <Card title="Pembayaran"><PaymentPanel id={t.id} total={t.total} recipient={direct ? null : { bank: t.recipient_bank!, holder: t.recipient_name!, last4: t.recipient_last4! }} formUrl={t.payment_mode === "FORM_B1" ? formB1(t) : null} /></Card>}
          {t.payments.length > 0 && (
            <Card title="Catatan pembayaran">
              <ul className="space-y-5 text-sm">{t.payments.map((p) => (
                <li key={p.id} className="space-y-1.5"><div className="flex items-start justify-between gap-3"><span className="tabular text-lg font-bold">{rupiah(p.amount)}</span><Badge tone={p.status === "TERKONFIRMASI" ? "baik" : p.status === "PERLU_REKONSILIASI" ? "buruk" : "netral"}>{PAY[p.status]}</Badge></div>
                  <p className="tabular">{tanggal(p.paid_on)}{p.reference && `, ref ${p.reference}`}</p><p className="text-body">Dicatat {p.created_by_name}{p.note && `. ${p.note}`}</p>
                  {p.issues.length > 0 && <ul className="list-disc pl-5">{p.issues.map((x) => <li key={x}>{ISSUE[x] ?? x}</li>)}</ul>}
                  {p.resolution_reason && <p>Keputusan: {p.resolution_reason}</p>}
                  <a className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4" href={p.proof_file_id ? `/api/bendahara/berkas/${p.proof_file_id}` : p.proof_url!} target="_blank" rel="noopener noreferrer">Lihat bukti<ExternalLink size={15} aria-hidden /></a></li>))}</ul>
              {doubt && (can("rekonsiliasi") ? <div className="mt-4 grid gap-2 border-t border-line pt-4"><p className="text-sm">Bayar ulang diblokir sampai ini diputuskan. Cocokkan dulu dengan mutasi bank.</p>
                <ActionDialog action="resolvePayment" label="Terima pembayaran" title="Terima pembayaran ini?" description="Kas berkurang sebesar nominal di bawah." args={{ p_payment: doubt.id, p_decision: "TERIMA" }} fields={[{ name: "p_amount", label: "Nominal yang benar-benar keluar", type: "money", value: doubt.amount }, { name: "p_reason", label: "Alasan", type: "textarea" }]} submit="Terima" variant="utama" className="w-full" />
                <ActionDialog action="resolvePayment" label="Batalkan catatan" title="Batalkan catatan ini?" description="Hanya bila uangnya memang tidak keluar." args={{ p_payment: doubt.id, p_decision: "BATALKAN", p_amount: null }} fields={[{ name: "p_reason", label: "Alasan", type: "textarea" }]} submit="Batalkan catatan" variant="bahaya" className="w-full" /></div>
                : <p className="mt-4 text-sm text-body">Menunggu keputusan rekonsiliasi dari Bendahara 2.</p>)}
              {paid && can("rekonsiliasi") && <div className="mt-4 border-t border-line pt-4"><ActionDialog action="reversePayment" label="Buat jurnal pembalik" title="Balik pembayaran ini?" description="Catatan lama tetap ada. Kas dikembalikan lewat jurnal pembalik dan alasannya tersimpan." args={{ p_payment: paid.id, ...(request ? {} : { p_reopen: false }) }}
                fields={[{ name: "p_reason", label: "Alasan", type: "textarea" }, ...(request ? [{ name: "p_reopen", label: "Buka lagi untuk dibayar ulang", type: "checkbox" as const }] : [])]} submit="Balik" variant="bahaya" className="w-full" /></div>}
            </Card>
          )}
          {next && !mine && <Link href={`/bendahara/transaksi/${next.id}`} className={buttonClass("garis", "w-full")}>Berikutnya: {next.code} ({waiting.count} {queue === "tinjau" ? "perlu ditinjau" : "siap dibayar"})</Link>}
          {!!google && t.sync && <p className="flex flex-wrap items-center gap-2 px-1 text-sm text-body"><Badge tone={SYNC[t.sync.status]!.tone}>{SYNC[t.sync.status]!.label}</Badge>{t.sync.synced_at && waktu(t.sync.synced_at)}{t.sync.error}</p>}
        </div>
      </div>
    </>
  );
}
function Data({ k, children }: { k: string; children: React.ReactNode }) { return <div className="min-w-0"><dt className="text-body">{k}</dt><dd className="break-words font-medium">{children}</dd></div>; }
