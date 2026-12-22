"use client";
import { useState } from "react";
import { post } from "@/lib/client";
import { ApiError, messageOf } from "@/lib/client";
import { PAYMENT, REVIEW, rupiah, waktu } from "@/lib/domain";
import { trackSchema } from "@/lib/schema";
import { ReceiptView } from "./receipt";
import { type RevisionData, SubmissionForm, type Submitted, type Team } from "./submission-form";
import { Badge, Button, Card, describe, Field, LateBadge, Notice, PageTitle } from "./ui";
import { Spinner } from "./uploads";

export function NewSubmission({ teams, latePolicy }: { teams: Team[]; latePolicy: string | null }) {
  const [done, setDone] = useState<Submitted | null>(null);
  if (done) return <ReceiptView data={done} teams={teams} />;
  return (
    <>
      <PageTitle sub="Isi pembelian, lampirkan nota, lalu dana diganti setelah bendahara menyetujui.">Ajukan Reimburse</PageTitle>
      <SubmissionForm mode="baru" teams={teams} latePolicy={latePolicy} onDone={(s) => { setDone(s); window.scrollTo({ top: 0 }); }} />
    </>
  );
}

type Status = { code: string; total: number; is_late: boolean; submitted_at: string; updated_at: string; review_status: string; payment_status: string; reason: string | null };
export function TrackStatus({ teams, latePolicy }: { teams: Team[]; latePolicy: string | null }) {
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "cek" | "revisi">("");
  const [problem, setProblem] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [revision, setRevision] = useState<RevisionData | null>(null);
  const [done, setDone] = useState<Submitted | null>(null);

  if (done) return <ReceiptView data={done} teams={teams} revised />;
  if (revision) return (<><PageTitle sub="Perbaiki bagian yang diminta. Tenggat tetap dihitung dari pengajuan pertama.">Revisi {revision.code}</PageTitle><SubmissionForm mode="revisi" teams={teams} latePolicy={latePolicy} revision={revision} onDone={setDone} /></>);

  const run = async (kind: "cek" | "revisi") => {
    const p = trackSchema.safeParse({ code, token });
    setProblem("");
    if (!p.success) { setErrors(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({}); setBusy(kind);
    try {
      if (kind === "cek") setStatus(await post<Status>("/api/status", p.data));
      else setRevision(await post<RevisionData>("/api/revisi/buka", p.data));
    } catch (e) { if (kind === "cek") setStatus(null); setProblem(e instanceof ApiError || e instanceof Error ? messageOf(e) : ""); } finally { setBusy(""); }
  };
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle sub="Masukkan kode dan token dari tanda terima pengajuanmu.">Cek Status</PageTitle>
      <Card>
        <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void run("cek"); }}>
          <Field label="Kode pengajuan" id="code" error={errors.code}><input className="control tabular uppercase" autoComplete="off" autoCapitalize="characters" placeholder="RB-2627-0001" {...describe("code", errors.code)} value={code}
            onChange={(e) => setCode(e.target.value)} onPaste={(e) => { const [a, b] = e.clipboardData.getData("text").trim().split(/\s+/); if (a && b) { e.preventDefault(); setCode(a); setToken(b); } }} /></Field>
          <Field label="Token pelacakan" id="token" error={errors.token}><input className="control tabular uppercase" autoComplete="off" autoCapitalize="characters" spellCheck={false} {...describe("token", errors.token)} value={token} onChange={(e) => setToken(e.target.value)} /></Field>
          <Button type="submit" disabled={!!busy} className="w-full sm:w-auto">{busy === "cek" ? <><Spinner />Mencari…</> : "Cek status"}</Button>
        </form>
        {problem && <div className="mt-5"><Notice tone="buruk" live>{problem}</Notice></div>}
      </Card>
      {status && (
        <div className="masuk mt-5" role="status">
          <Card>
            <p className="tabular font-display text-2xl font-bold">{status.code}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Badge tone={REVIEW[status.review_status]!.tone}>{REVIEW[status.review_status]!.label}</Badge>{status.review_status === "DISETUJUI" && <Badge tone={PAYMENT[status.payment_status]!.tone}>{PAYMENT[status.payment_status]!.label}</Badge>}{status.is_late && <LateBadge />}</div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-3">
              <div><dt className="text-sm text-body">Total</dt><dd className="tabular font-bold">{rupiah(status.total)}</dd></div>
              <div><dt className="text-sm text-body">Dikirim</dt><dd className="tabular">{waktu(status.submitted_at)}</dd></div>
              <div><dt className="text-sm text-body">Terakhir berubah</dt><dd className="tabular">{waktu(status.updated_at)}</dd></div>
            </dl>
            {status.reason && <div className="mt-5"><Notice tone="tunggu" title="Catatan bendahara">{status.reason}</Notice></div>}
            {status.review_status === "PERLU_REVISI" && <Button className="mt-5" disabled={!!busy} onClick={() => run("revisi")}>{busy === "revisi" ? <><Spinner />Membuka…</> : "Perbaiki pengajuan"}</Button>}
          </Card>
        </div>
      )}
    </div>
  );
}
