"use client";
import { ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, post, useReady } from "@/lib/client";
import { isDirect, type SavedProfile, type Status, rupiah, tanggal, waktu } from "@/lib/domain";
import { lookupSchema } from "@/lib/schema";
import { PushCard, releasePush } from "./push";
import { ReceiptView } from "./receipt";
import { RefreshOnReturn } from "./refresh";
import { type RevisionData, SubmissionForm, type SubmitResult, type Team } from "./submission-form";
import { Button, Card, cx, describe, Field, LateBadge, Notice, PageTitle } from "./ui";
import { Spinner } from "./uploads";

export function NewSubmission({ teams, latePolicy, nota, saved, mine, pushKey }: { teams: Team[]; latePolicy: string | null; nota: boolean; saved: SavedProfile | null; mine: Status[]; pushKey: string | null }) {
  const [done, setDone] = useState<SubmitResult | null>(null);
  const [known, setKnown] = useState(saved);
  const [round, setRound] = useState(0);
  // Yang perlu diperbaiki selalu di atas, sisanya dari yang terbaru.
  const recent = known ? [...mine].sort((a, b) => Number(b.review_status === "PERLU_REVISI") - Number(a.review_status === "PERLU_REVISI")).slice(0, 3) : [];
  const reset = (forget: boolean) => {
    if (forget) { setKnown(null); void releasePush(false).then(() => post("/api/perangkat/lupa")).catch(() => { /* cookie tetap ada, bisa dihapus lagi dari Cek Status */ }); }
    setRound(round + 1);
  };
  if (done) return <ReceiptView data={done} pushKey={pushKey} />;
  return (
    <>
      <PageTitle sub="Isi pembelian dan lampirkan notanya, lalu bendahara memeriksa dan menyelesaikan pembayarannya.">Ajukan Pembelian</PageTitle>
      {recent.length > 0 && (
        <section aria-labelledby="riwayatmu" className="mb-6 overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4"><h2 id="riwayatmu" className="py-3 font-bold">Pengajuanmu</h2><Link href="/status" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4">Lihat semua ({mine.length})</Link></div>
          <ul className="divide-y divide-line">{recent.map((s) => { const p = progress(s), revise = s.review_status === "PERLU_REVISI"; return (
            <li key={s.code}><Link href="/status" className={cx("flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 hover:bg-canvas", revise && "bg-primary-light")}>
              <span className="min-w-0"><span className={cx("block font-semibold", revise && "text-primary-dark")}>{p.title}</span><span className="tabular block truncate text-sm text-body">{s.code}, {s.purpose}</span></span>
              <span className="tabular flex shrink-0 items-center gap-2 font-semibold">{rupiah(s.total)}<ArrowRight size={18} aria-hidden /></span></Link></li>); })}</ul>
        </section>
      )}
      {/* key: mengosongkan isian berarti mulai dari form baru. */}
      <SubmissionForm key={round} mode="baru" teams={teams} latePolicy={latePolicy} nota={nota} saved={known} onReset={reset} onDone={(r) => { setDone(r); window.scrollTo({ top: 0 }); }} />
    </>
  );
}

type Stage = "selesai" | "kini" | "nanti" | "gagal";
/** Terjemahkan dua status internal menjadi satu alur yang dibaca pemohon. */
function progress(s: Status): { title: string; detail: string; steps: [string, Stage][] } {
  const steps = (review: Stage, pay: Stage): [string, Stage][] => [["Dikirim", "selesai"], ["Ditinjau", review], ["Dibayar", pay]];
  if (s.review_status === "DITOLAK") return s.reason === "Dibatalkan oleh pemohon" ? { title: "Dibatalkan", detail: "Kamu membatalkan pengajuan ini.", steps: steps("gagal", "nanti") } : { title: "Ditolak", detail: "Bendahara tidak menyetujui pengajuan ini.", steps: steps("gagal", "nanti") };
  if (s.review_status === "PERLU_REVISI") return { title: "Perlu diperbaiki", detail: "Perbaiki sesuai catatan bendahara, lalu kirim lagi.", steps: steps("kini", "nanti") };
  if (s.review_status === "MENUNGGU") return { title: "Menunggu ditinjau", detail: "Bendahara sedang memeriksa nota dan persetujuan kaptenmu.", steps: steps("kini", "nanti") };
  const on = s.paid_on ? ` pada ${tanggal(s.paid_on)}` : "", direct = isDirect(s.code);
  if (s.payment_status === "DIBAYAR") return { title: "Dibayar", detail: direct ? `Sudah dibayar langsung oleh bendahara${on}.` : `Dana sudah ditransfer${on}. Cek rekeningmu.`, steps: steps("selesai", "selesai") };
  if (s.payment_status === "DIBATALKAN") return { title: "Pembayaran dibatalkan", detail: "Hubungi bendahara untuk kelanjutannya.", steps: steps("selesai", "gagal") };
  return { title: "Disetujui", detail: direct ? "Tinggal menunggu bendahara mencatat pembayarannya." : s.payment_status === "DIPROSES" ? "Bendahara sedang mentransfer danamu." : "Tinggal menunggu transfer dari bendahara.", steps: steps("selesai", "kini") };
}
function StatusCard({ s, children }: { s: Status; children?: ReactNode }) {
  const p = progress(s);
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0"><h2 className="text-xl font-bold">{p.title}</h2><p className="tabular break-words text-sm text-body">{s.code}{s.purpose && `, ${s.purpose}`}</p></div>
        <p className="tabular font-display text-2xl font-bold">{rupiah(s.total)}</p>
      </div>
      <ol className="mt-5 grid grid-cols-3 gap-2">
        {p.steps.map(([label, stage]) => (
          <li key={label} aria-current={stage === "kini" ? "step" : undefined} className="text-sm">
            <span className={cx("block h-1 rounded-full", stage === "selesai" ? "bg-good" : stage === "nanti" ? "bg-line" : stage === "kini" ? "bg-ink" : "bg-primary")} />
            <span className={cx("mt-2 flex items-center gap-1", stage === "nanti" ? "text-body" : "font-semibold")}>{stage === "selesai" && <Check size={15} aria-hidden />}{stage === "gagal" && <X size={15} aria-hidden />}{label}<span className="sr-only">{{ selesai: " (selesai)", kini: " (sedang berjalan)", nanti: " (belum)", gagal: " (tidak dilanjutkan)" }[stage]}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-4">{p.detail}</p>
      {s.reason && s.reason !== "Dibatalkan oleh pemohon" && <div className="mt-4"><Notice tone="tunggu" title="Catatan bendahara">{s.reason}</Notice></div>}
      <p className="tabular mt-4 flex flex-wrap items-center gap-2 text-sm text-body">Dikirim {waktu(s.submitted_at)}{s.is_late && <LateBadge />}</p>
      {children}
    </Card>
  );
}

export function TrackStatus({ teams, latePolicy, nota, mine, pushKey }: { teams: Team[]; latePolicy: string | null; nota: boolean; mine: Status[]; pushKey: string | null }) {
  const router = useRouter(), ready = useReady();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [found, setFound] = useState<Status | null>(null);
  const [revision, setRevision] = useState<RevisionData | null>(null);
  const [done, setDone] = useState<SubmitResult | null>(null);
  const cancel = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Status | null>(null);

  // Link pribadi: /status#KODE.TOKEN. Fragmennya langsung dihapus dari bilah alamat.
  useEffect(() => {
    const read = async () => {
      const link = location.hash.slice(1);
      if (!link) return;
      history.replaceState(null, "", location.pathname);
      setBusy("link"); setProblem("");
      try { await post<Status>("/api/status", { link }); router.refresh(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(""); }
    };
    void read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [router]);

  // Revisi punya entri riwayat sendiri, jadi tombol Kembali HP menutupnya dan tidak keluar dari Cek Status. Sisa langkah dari sebelum halaman dimuat ulang dilewati.
  useEffect(() => {
    const left = Number(history.state?.langkah ?? -1);
    if (left >= 0) history.go(-left - 1);
    const back = (e: PopStateEvent) => { if (e.state?.langkah === undefined) setRevision(null); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  if (done) return <ReceiptView data={done} revised pushKey={pushKey} />;
  if (revision) return (<><PageTitle sub="Perbaiki bagian yang diminta. Tenggat tetap dihitung dari pengajuan pertama.">Revisi {revision.code}</PageTitle><SubmissionForm mode="revisi" teams={teams} latePolicy={latePolicy} nota={nota} revision={revision} onDone={(r) => { setDone(r); window.scrollTo({ top: 0 }); }} /></>);

  const act = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); setProblem(""); try { await fn(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(""); } };
  const revise = async (code: string) => {
    const data = await post<RevisionData>("/api/revisi/buka", { code });
    history.pushState({ langkah: 0 }, "");
    setRevision(data);
    window.scrollTo({ top: 0 });
  };
  const lookup = (form: HTMLFormElement) => {
    const d = Object.fromEntries(new FormData(form)), p = lookupSchema.safeParse(d);
    setFound(null);
    if (!p.success) return setErrors(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    void act("cari", async () => setFound(await post<Status>("/api/status", d)));
  };
  return (
    <div className="mx-auto max-w-2xl">
      <RefreshOnReturn />
      <PageTitle sub={mine.length ? "Pengajuan dari perangkat ini muncul otomatis." : "Buka link status dari tanda terima atau WhatsApp, atau cari di bawah."}>Cek Status</PageTitle>
      <div className="space-y-5">
        {busy === "link" && <p role="status" className="flex items-center gap-2"><Spinner />Membuka pengajuanmu…</p>}
        {problem && <Notice tone="buruk" live>{problem}</Notice>}
        <ul className="space-y-4" aria-label="Pengajuan di perangkat ini">
          {mine.map((s) => (
            <li key={s.code} className="masuk"><StatusCard s={s}>
              {["MENUNGGU", "PERLU_REVISI"].includes(s.review_status) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {s.review_status === "PERLU_REVISI" && <Button disabled={!!busy} onClick={() => act(s.code, () => revise(s.code))}>{busy === s.code ? <><Spinner />Membuka…</> : "Perbaiki pengajuan"}</Button>}
                  <Button variant="halus" disabled={!!busy} onClick={() => { setTarget(s); cancel.current?.showModal(); }}>Batalkan pengajuan</Button>
                </div>
              )}
            </StatusCard></li>
          ))}
        </ul>
        {mine.length > 0 && <PushCard publicKey={pushKey} />}
        <Card title={mine.length ? "Cari pengajuan lain" : "Cari pengajuan"}>
          <form method="post" noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); lookup(e.currentTarget); }}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Kode pengajuan" id="code" error={errors.code} hint="Diawali RB atau PL, ada di tanda terima."><input name="code" className="control tabular uppercase" autoComplete="off" autoCapitalize="characters" placeholder="RB-2627-0001" {...describe("code", errors.code, true)} /></Field>
              <Field label="Nomor WhatsApp" id="wa" error={errors.wa} hint="Yang diisi saat mengajukan."><input name="wa" className="control tabular" inputMode="tel" autoComplete="tel" placeholder="0812 3456 7890" {...describe("wa", errors.wa, true)} /></Field>
            </div>
            <Button type="submit" variant={mine.length ? "garis" : "utama"} disabled={!!busy || !ready} className="w-full sm:w-auto">{busy === "cari" ? <><Spinner />Mencari…</> : "Cek status"}</Button>
          </form>
        </Card>
        {found && <div role="status" className="masuk"><StatusCard s={found}>{found.review_status === "PERLU_REVISI" && <p className="mt-3 text-sm text-body">Untuk memperbaikinya, buka link status yang kamu simpan atau minta bendahara mengirim ulang ke WhatsApp-mu.</p>}</StatusCard></div>}
        {mine.length > 0 && <p className="text-sm text-body">Memakai perangkat bersama? <button type="button" disabled={!!busy} className="min-h-11 font-semibold text-ink underline underline-offset-4" onClick={() => act("lupa", async () => { await releasePush(false); await post("/api/perangkat/lupa"); router.refresh(); })}>Lupakan perangkat ini</button></p>}
      </div>
      <dialog ref={cancel} aria-labelledby="batal-judul" className="w-[min(26rem,calc(100vw-2rem))] rounded-2xl p-6 backdrop:bg-black/60">
        <h2 id="batal-judul" className="text-xl font-bold">Batalkan {target?.code}?</h2>
        <p className="mt-2 text-sm text-body">Pengajuan ini tidak akan ditinjau lagi dan tidak bisa dibuka kembali. Kamu tetap bisa mengajukan ulang.</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2"><Button variant="halus" onClick={() => cancel.current?.close()}>Kembali</Button>
          <Button variant="bahaya" onClick={() => { cancel.current?.close(); void act(`batal`, async () => { await post("/api/pengajuan/batal", { code: target!.code }); router.refresh(); }); }}>Ya, batalkan</Button></div>
      </dialog>
    </div>
  );
}
