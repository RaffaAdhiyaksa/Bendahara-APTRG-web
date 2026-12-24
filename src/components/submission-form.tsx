"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Copy, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, type FieldPath, type Resolver, useFieldArray, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { ApiError, messageOf, post } from "@/lib/client";
import { addDays, deadlineFor, isDirect, isLate, type FileKind, rupiah, type SavedProfile, splitByTeam, subtotal, tanggal, wibDate } from "@/lib/domain";
import { guestReimburseSchema, itemSchema, paymentSchema, purchaseSchema, recipientSchema, recordSchema, reviseRecipient } from "@/lib/schema";
import { BankInput } from "./bank";
import { MoneyInput } from "./money";
import { Badge, Button, Card, cx, describe, Field, Notice } from "./ui";
import { Spinner, type Upload, UploadBox, useUploads } from "./uploads";

export type Team = { id: string; name: string };
export type Kind = "REIMBURSE" | "LANGSUNG";
export type FormValues = {
  kind: Kind;
  buyer_name: string; contact_wa: string; purpose: string; team_ids: string[]; purchase_date: string; late_reason: string;
  items: { name: string; qty: string; unit: string; unit_price: number | undefined; receipt_file_id: string }[];
  recipient: { bank: string; account: string; name: string; account_from?: string }; declared: boolean;
  fund_source: string; payment: { amount: number | undefined; paid_on: string; reference: string; note: string }; duplicate_note: string;
};
export type RevisionData = {
  code: string; reason: string; first_submitted_at: string; buyer_name: string; contact_wa: string; purpose: string; purchase_date: string; late_reason: string | null;
  recipient_bank: string | null; recipient_name: string | null; recipient_last4: string | null; team_ids: string[];
  items: { name: string; qty: number; unit: string; unit_price: number; receipt_file_id: string }[]; files: { id: string; kind: FileKind; name: string }[];
};
export type SubmitResult = { receipt: { code: string; total: number; is_late: boolean; submitted_at: string; review_status: string; payment_status: string }; token?: string; wa?: string | null };
export type Submitted = { result: SubmitResult; values: FormValues; note?: string };
type Mode = "baru" | "revisi" | "staf";

const DRAFT = "aptrg-draf-pengajuan";
const emptyItem = { name: "", qty: "1", unit: "pcs", unit_price: undefined, receipt_file_id: "" };
const EMPTY: FormValues = {
  kind: "REIMBURSE",
  buyer_name: "", contact_wa: "", purpose: "", team_ids: [], purchase_date: "", late_reason: "", items: [emptyItem],
  recipient: { bank: "", account: "", name: "" }, declared: false, fund_source: "", payment: { amount: undefined, paid_on: "", reference: "", note: "" }, duplicate_note: "",
};
const KINDS: Record<"baru" | "staf", [Kind, string, string][]> = {
  baru: [["REIMBURSE", "Saya dulu (reimburse)", "Uangmu diganti ke rekeningmu setelah disetujui."], ["LANGSUNG", "Bendahara (pembayaran langsung)", "Kirim nota dan ACC kapten, tanpa mengisi rekening."]],
  staf: [["REIMBURSE", "Reimburse", "Anggota sudah menalangi, uangnya diganti nanti."], ["LANGSUNG", "Langsung", "Sudah dibayar bendahara dari kas."]],
};
const STEP_FIELDS: FieldPath<FormValues>[][] = [
  ["buyer_name", "contact_wa", "purpose", "team_ids", "purchase_date", "late_reason"], ["items"], ["recipient", "declared", "fund_source", "payment", "duplicate_note"],
];

/** Rekening lama yang boleh dipakai tanpa mengetik nomornya lagi, selama banknya tidak diganti. */
type KnownAccount = { bank: string; last4: string };
function schemaFor(mode: Mode, kind: Kind, submittedAt: string | undefined, known: KnownAccount | null) {
  const direct = recordSchema.options[1].shape, paysNow = kind === "LANGSUNG" && mode === "staf";
  const shape = purchaseSchema.extend({
    items: z.array(itemSchema).min(1).max(50),
    recipient: kind === "LANGSUNG" ? z.any() : mode === "revisi" ? reviseRecipient : mode === "baru" ? guestReimburseSchema.shape.recipient : recipientSchema,
    declared: mode === "staf" ? z.any() : z.literal(true, "Centang pernyataan dulu."),
    fund_source: paysNow ? direct.fund_source : z.any(),
    payment: paysNow ? paymentSchema.omit({ proof_file_id: true }) : z.any(),
    duplicate_note: z.any(), ...(mode === "staf" ? { contact_wa: direct.contact_wa } : {}),
  });
  return shape.superRefine((v, ctx) => {
    if (kind === "REIMBURSE" && known && !v.recipient.account && v.recipient.bank.trim().toLowerCase() !== known.bank.toLowerCase()) {
      ctx.addIssue({ code: "custom", path: ["recipient", "account"], message: "Banknya diganti. Isi juga nomor rekeningnya." });
    }
    if (v.purchase_date > wibDate()) ctx.addIssue({ code: "custom", path: ["purchase_date"], message: "Tanggal pembelian tidak boleh di masa depan." });
    if (kind === "REIMBURSE" && isLate(v.purchase_date, submittedAt ? new Date(submittedAt) : new Date()) && v.late_reason.length < 5) {
      ctx.addIssue({ code: "custom", path: ["late_reason"], message: "Tulis alasan keterlambatan, minimal 5 karakter." });
    }
  });
}

const fromSaved = (s: SavedProfile): FormValues => ({
  ...EMPTY, buyer_name: s.buyer_name, contact_wa: s.contact_wa ? `0${s.contact_wa.slice(2)}` : "", team_ids: s.team_ids,
  ...(s.account ? { recipient: { bank: s.account.bank, account: "", name: s.account.name, account_from: s.code } } : {}),
});
function fromRevision(r: RevisionData): { values: FormValues; files: Upload[] } {
  return {
    values: {
      ...EMPTY, kind: isDirect(r.code) ? "LANGSUNG" : "REIMBURSE", buyer_name: r.buyer_name, contact_wa: r.contact_wa ?? "", purpose: r.purpose, team_ids: r.team_ids, purchase_date: r.purchase_date, late_reason: r.late_reason ?? "",
      items: r.items.map((i) => ({ ...i, qty: String(Number(i.qty)).replace(".", ",") })), recipient: { bank: r.recipient_bank ?? "", account: "", name: r.recipient_name ?? "" },
    },
    files: r.files.map((f) => ({ id: f.id, fileId: f.id, kind: f.kind, name: f.name, state: "siap", progress: 100 })),
  };
}

export function SubmissionForm({ mode, teams, latePolicy, revision, saved, onForget, request = post, onDone }: {
  mode: Mode; teams: Team[]; latePolicy: string | null; revision?: RevisionData; saved?: SavedProfile | null; onForget?: () => void; request?: typeof post; onDone: (s: Submitted) => void;
}) {
  const start = useMemo(() => (revision ? fromRevision(revision) : { values: saved ? fromSaved(saved) : EMPTY, files: [] }), [revision, saved]);
  const known = useMemo<KnownAccount | null>(() => (revision ? (revision.recipient_bank && revision.recipient_last4 ? { bank: revision.recipient_bank, last4: revision.recipient_last4 } : null) : saved?.account ?? null), [revision, saved]);
  const [step, setStep] = useState(0);
  const [fileErrors, setFileErrors] = useState<{ nota?: string; acc?: string; bukti?: string }>({});
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [sending, setSending] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [undo, setUndo] = useState<{ index: number; items: FormValues["items"] } | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const uploads = useUploads(mode, start.files);
  const key = useRef("");
  const lost = useRef<{ body: unknown; values: FormValues } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);

  const resolver: Resolver<FormValues> = (v, c, o) => (zodResolver(schemaFor(mode, v.kind, revision?.first_submitted_at, known) as never) as unknown as Resolver<FormValues>)(v, c, o);
  const form = useForm<FormValues>({ defaultValues: start.values, mode: "onTouched", delayError: 250, resolver });
  const { register, control, setValue, getValues, trigger, reset, formState: { errors } } = form;
  const items = useFieldArray({ control, name: "items" });
  const v = useWatch({ control }) as FormValues;
  // Bendahara yang mencatat sendiri sudah membayar. Anggota hanya mengajukan, dan bendahara membayar setelah memeriksa.
  const { kind } = v, reimburse = kind === "REIMBURSE", paysNow = !reimburse && mode === "staf";

  // Pesan salah hilang begitu isiannya diubah, bukan saat pindah kolom. Kalau tidak, halaman bergeser di tengah klik berikutnya dan kliknya meleset.
  useEffect(() => form.subscribe({ formState: { values: true }, callback: ({ name }) => { if (name && name !== "items" && form.getFieldState(name as FieldPath<FormValues>).error) void form.trigger(name as FieldPath<FormValues>); } }), [form]);
  // Draf hanya di tab ini, tanpa rekening dan foto, supaya isian selamat bila kamera menutup tab.
  useEffect(() => {
    if (mode !== "baru") return;
    try { const d = sessionStorage.getItem(DRAFT); if (d) reset({ ...start.values, ...Object.fromEntries(Object.entries(JSON.parse(d)).filter(([, x]) => (Array.isArray(x) ? x.length : x))) }); } catch { /* draf rusak diabaikan */ }
  }, [mode, reset, start]);
  useEffect(() => {
    if (mode !== "baru") return;
    const t = setTimeout(() => {
      const { kind, buyer_name, contact_wa, purpose, team_ids, purchase_date, late_reason } = v;
      try { sessionStorage.setItem(DRAFT, JSON.stringify({ kind, buyer_name, contact_wa, purpose, team_ids, purchase_date, late_reason, items: v.items.map((i) => ({ ...i, receipt_file_id: "" })) })); } catch { /* penyimpanan penuh atau diblokir */ }
    }, 400);
    return () => clearTimeout(t);
  }, [mode, v]);

  const notas = uploads.of("NOTA");
  const total = v.items.reduce((s, i) => s + subtotal(i.qty ?? "", i.unit_price ?? 0), 0);
  const split = splitByTeam(total, v.team_ids);
  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? id;
  const late = reimburse && !!v.purchase_date && isLate(v.purchase_date, revision ? new Date(revision.first_submitted_at) : new Date());
  const err = (p: string): string | undefined => p.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], errors) as never as string | undefined;
  const msg = (p: string) => (err(p) as unknown as { message?: string } | undefined)?.message;
  const accMasked = v.recipient.account ? `•••• ${v.recipient.account.replace(/\D/g, "").slice(-4)}` : known ? `•••• ${known.last4} (${revision ? "tidak diubah" : "seperti sebelumnya"})` : "";

  const go = (n: number) => { setStep(n); setProblem(null); requestAnimationFrame(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }); };
  const checkFiles = () => {
    const e: typeof fileErrors = {};
    const ready = (k: FileKind) => uploads.of(k).some((f) => f.state === "siap");
    if (!ready("NOTA")) e.nota = "Unggah minimal satu nota.";
    else if (uploads.of("NOTA").some((f) => f.state === "gagal")) e.nota = "Ada nota yang gagal terunggah. Coba lagi atau hapus.";
    if (!paysNow && !ready("ACC_KAPTEN")) e.acc = "Unggah screenshot chat ACC kapten.";
    setFileErrors(e);
    return !e.nota && !e.acc;
  };
  const next = async () => {
    // Nota tunggal otomatis dipakai semua barang. Pilihan ke nota yang sudah dihapus dikosongkan supaya dipilih ulang.
    if (step === 1) getValues("items").forEach((i, n) => { if (!notas.some((f) => f.id === i.receipt_file_id)) setValue(`items.${n}.receipt_file_id`, notas.length === 1 ? notas[0]!.id : ""); });
    const fields = await trigger(STEP_FIELDS[step], { shouldFocus: true });
    const files = step !== 1 || checkFiles();
    if (!fields || !files) return;
    if (uploads.busy) { setProblem(new ApiError("TUNGGU", "Tunggu sampai semua berkas selesai diunggah.")); return; }
    if (step === 1 && paysNow && getValues("payment.amount") === undefined) setValue("payment.amount", total);
    go(step + 1);
  };
  const review = async () => {
    setProblem(null);
    const ok = await trigger(undefined, { shouldFocus: true });
    const proof = !paysNow || uploads.of("BUKTI_BAYAR").some((f) => f.state === "siap");
    setFileErrors((e) => ({ ...e, bukti: proof ? undefined : "Unggah bukti pembayaran." }));
    if (duplicate && getValues("duplicate_note").trim().length < 5) { form.setError("duplicate_note", { message: "Tulis alasan minimal 5 karakter." }); return; }
    if (!checkFiles()) return go(1);
    if (uploads.busy) return setProblem(new ApiError("TUNGGU", "Tunggu sampai semua berkas selesai diunggah."));
    if (ok && proof) confirm.current?.showModal();
    else setProblem(new ApiError("ISIAN", "Ada isian yang perlu diperbaiki. Cek juga langkah sebelumnya."));
  };

  const send = async () => {
    confirm.current?.close();
    setSending(true); setProblem(null);
    const d = getValues();
    key.current ||= crypto.randomUUID();
    const fileId = (id: string) => uploads.files.find((f) => f.id === id)?.fileId ?? id;
    const first = (k: FileKind) => uploads.of(k).find((f) => f.state === "siap")?.fileId ?? null;
    const base = {
      buyer_name: d.buyer_name, contact_wa: d.contact_wa, purpose: d.purpose, team_ids: d.team_ids, purchase_date: d.purchase_date, late_reason: late ? d.late_reason : "",
      items: d.items.map((i) => ({ ...i, receipt_file_id: fileId(i.receipt_file_id) })), acc_file_id: first("ACC_KAPTEN"),
      invoice_file_ids: uploads.of("INVOICE").filter((f) => f.state === "siap").map((f) => f.fileId), idempotency_key: key.current,
    };
    const body = mode === "revisi" ? { ...base, recipient: reimburse ? d.recipient : null, declared: d.declared }
      : mode === "baru" ? { ...base, kind, ...(reimburse ? { recipient: d.recipient } : {}), declared: d.declared }
      : reimburse ? { ...base, kind, recipient: d.recipient, duplicate_note: d.duplicate_note }
      : { ...base, kind, fund_source: d.fund_source, duplicate_note: d.duplicate_note, payment: { ...d.payment, proof_file_id: first("BUKTI_BAYAR") } };
    const url = { baru: "/api/pengajuan", revisi: "/api/revisi/kirim", staf: "/api/bendahara/catat" }[mode];
    const finish = (result: SubmitResult, values: FormValues, note?: string) => {
      try { sessionStorage.removeItem(DRAFT); } catch { /* abaikan */ }
      onDone({ result, values, note });
    };
    try {
      finish(await request<SubmitResult>(url, body), d);
    } catch (e) {
      const a = e instanceof ApiError ? e : new ApiError("GAGAL", messageOf(e));
      if (a.code === "JARINGAN") lost.current ??= { body, values: d };
      // Kiriman yang responsnya hilang ternyata sudah masuk, lalu isian diubah: ambil tanda terima yang asli.
      if (a.code === "IDEMPOTENSI_BEDA" && lost.current) {
        try {
          const old = lost.current;
          return finish(await request<SubmitResult>(url, old.body), old.values, "Kiriman pertamamu ternyata sudah tersimpan sebelum koneksi putus. Perubahan setelah itu tidak ikut tersimpan.");
        } catch { /* tampilkan galat aslinya */ }
      }
      if (a.code === "MUNGKIN_GANDA") setDuplicate(true);
      if (a.code === "TERLAMBAT" || a.code === "TANGGAL_DEPAN") go(0);
      setProblem(a);
      setSending(false);
    }
  };

  const removeRows = (index: number, count = 1) => {
    setUndo({ index, items: getValues("items").slice(index, index + count) });
    items.remove(Array.from({ length: count }, (_, k) => index + k));
  };
  const setRows = (n: number) => {
    const now = getValues("items");
    if (n > now.length) items.append(Array.from({ length: Math.min(n, 50) - now.length }, () => ({ ...emptyItem, receipt_file_id: notas.length === 1 ? notas[0]!.id : "" })), { shouldFocus: false });
    // Angka dikecilkan: baris paling bawah dihapus, dan masih bisa diurungkan.
    if (n >= 1 && n < now.length) removeRows(n, now.length - Math.floor(n));
  };
  const titles = ["Pembelian", "Barang dan bukti", reimburse ? "Tujuan dan konfirmasi" : paysNow ? "Pembayaran dan konfirmasi" : "Konfirmasi"];
  const last = step === 2;
  const main = (
    <Button type="submit" className="flex-1 lg:flex-none lg:px-8" disabled={sending}>
      {sending ? <><Spinner />Mengirim…</> : last ? (mode === "staf" ? "Periksa dan simpan" : "Periksa dan kirim") : <>Lanjut<ArrowRight size={18} aria-hidden /></>}
    </Button>
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form noValidate onSubmit={(e) => { e.preventDefault(); void (last ? review() : next()); }} className="min-w-0 pb-28 lg:pb-0">
        <ol className="mb-6 grid grid-cols-3 items-start gap-2">
          {titles.map((t, i) => (
            <li key={t} aria-current={i === step ? "step" : undefined}>
              <button type="button" disabled={i >= step || sending} onClick={() => go(i)} className="flex min-h-11 w-full flex-col items-stretch justify-start text-left disabled:cursor-default">
                <span className={cx("block h-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-line")} />
                <span className={cx("mt-2 block text-xs leading-snug sm:text-sm", i === step ? "font-bold" : "text-body")}><span className="tabular">{i + 1}.</span> {t}{i < step && <span className="sr-only"> (selesai, buka lagi)</span>}</span>
              </button>
            </li>
          ))}
        </ol>
        {revision && <div className="mb-5"><Notice tone="tunggu" title={`Catatan bendahara untuk ${revision.code}`}>{revision.reason}</Notice></div>}
        <Card>
          <h2 ref={heading} tabIndex={-1} className="mb-5 text-xl font-bold outline-none">{titles[step]}</h2>

          {step === 0 && (
            <div className="masuk space-y-5">
              {saved && <Notice tone="info">Nama, WhatsApp, {saved.account ? "tim, dan rekening" : "dan tim"} diisi dari pengajuan terakhir di perangkat ini. <button type="button" onClick={() => { try { sessionStorage.removeItem(DRAFT); } catch { /* abaikan */ } onForget?.(); }} className="min-h-11 font-semibold underline underline-offset-4">Bukan kamu? Kosongkan</button></Notice>}
              {mode !== "revisi" && (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-semibold">{mode === "staf" ? "Jenis transaksi" : "Siapa yang membayar ke toko?"}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {KINDS[mode === "staf" ? "staf" : "baru"].map(([k, t, d]) => (
                      <label key={k} className={cx("flex min-h-11 cursor-pointer gap-3 rounded-xl border p-3.5", kind === k ? "border-ink bg-canvas" : "border-edge")}>
                        <input type="radio" name="kind" className="mt-1 h-4 w-4 accent-primary" checked={kind === k} onChange={() => setValue("kind", k, { shouldDirty: true })} />
                        <span><span className="block font-semibold">{t}</span><span className="text-sm text-body">{d}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Nama pembeli" id="buyer_name" error={msg("buyer_name")}><input className="control" autoComplete="name" {...describe("buyer_name", msg("buyer_name"))} {...register("buyer_name")} /></Field>
                <Field label="Nomor WhatsApp" id="contact_wa" optional={mode === "staf"} error={msg("contact_wa")} hint="Dipakai bendahara bila ada yang perlu dikoreksi.">
                  <input className="control tabular" inputMode="tel" autoComplete="tel" placeholder="0812 3456 7890" {...describe("contact_wa", msg("contact_wa"), true)} {...register("contact_wa")} />
                </Field>
              </div>
              <Field label="Kebutuhan" id="purpose" error={msg("purpose")} hint="Contoh: suku cadang sayap untuk uji terbang.">
                <input className="control" {...describe("purpose", msg("purpose"), true)} {...register("purpose")} />
              </Field>
              <Controller control={control} name="team_ids" render={({ field }) => (
                <fieldset aria-describedby={msg("team_ids") ? "team_ids-error" : undefined}>
                  <legend className="text-sm font-semibold">Tim atau divisi</legend>
                  <p className="mb-2.5 mt-0.5 text-sm text-body">Pilih semua tim yang ikut memakai. Biaya dibagi rata.</p>
                  <div className="flex flex-wrap gap-2">
                    {teams.map((t, n) => {
                      const on = field.value.includes(t.id);
                      return (
                        <label key={t.id} className={cx("inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors", on ? "border-ink bg-ink text-white" : "border-edge bg-surface")}>
                          <input ref={n === 0 ? field.ref : undefined} type="checkbox" className="h-4 w-4 accent-primary" checked={on} onBlur={field.onBlur}
                            onChange={() => field.onChange(on ? field.value.filter((x) => x !== t.id) : [...field.value, t.id])} />{t.name}
                        </label>
                      );
                    })}
                  </div>
                  {msg("team_ids") && <p id="team_ids-error" className="mt-2 text-sm font-medium text-primary-dark">{msg("team_ids")}</p>}
                </fieldset>
              )} />
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Tanggal pembelian" id="purchase_date" error={msg("purchase_date")} hint={reimburse ? (v.purchase_date ? <>Batas pengajuan <strong className="tabular">{tanggal(deadlineFor(v.purchase_date))}, 23.59 WIB</strong>.</> : "Batas pengajuan 5 hari setelah tanggal ini.") : undefined}>
                  <input type="date" max={wibDate()} className="control tabular" {...describe("purchase_date", msg("purchase_date"), reimburse)} {...register("purchase_date")} />
                </Field>
                <div role="group" aria-label="Pilih tanggal cepat" className="flex flex-wrap items-start gap-2 sm:pt-[1.625rem]">
                  {["Hari ini", "Kemarin", "2 hari lalu"].map((l, n) => { const day = addDays(wibDate(), -n), on = v.purchase_date === day; return <Button key={l} variant={on ? "gelap" : "garis"} aria-pressed={on} onClick={() => setValue("purchase_date", day, { shouldValidate: true, shouldDirty: true })}>{l}</Button>; })}
                </div>
              </div>
              {late && (
                <div className="masuk space-y-4">
                  <Notice tone="tunggu" title="Pengajuan ini terlambat">Kamu tetap bisa mengirimnya. Bendahara akan meninjau alasannya. {latePolicy ?? "Sanksi, bila ada, diputuskan bendahara."}</Notice>
                  <Field label="Alasan terlambat" id="late_reason" error={msg("late_reason")}><textarea rows={3} className="control" {...describe("late_reason", msg("late_reason"))} {...register("late_reason")} /></Field>
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="masuk space-y-8">
              <UploadBox uploads={uploads} kind="NOTA" max={12} title="Nota pembelian" error={fileErrors.nota} hint="Satu nota boleh dipakai untuk banyak barang. Pastikan tulisan dan totalnya terbaca."
                onAdded={(made) => { if (notas.length === 0 && made.length === 1) getValues("items").forEach((_, n) => setValue(`items.${n}.receipt_file_id`, made[0]!.id)); }} />
              <div>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                  <h3 className="font-bold">Daftar barang</h3>
                  <label className="flex items-center gap-2 text-sm font-semibold">Banyak jenis barang
                    <input type="number" min={1} max={50} inputMode="numeric" className="control tabular w-20" key={items.fields.length} defaultValue={items.fields.length}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} onBlur={(e) => { const n = Math.floor(Number(e.currentTarget.value)); if (n >= 1 && n <= 50) setRows(n); else e.currentTarget.value = String(items.fields.length); }} />
                  </label>
                </div>
                <ul className="space-y-3">
                  {items.fields.map((f, n) => {
                    const p = `items.${n}` as const, i = v.items[n];
                    return (
                      <li key={f.id} className="rounded-xl border border-line bg-canvas p-3.5 sm:p-4">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <p className="font-semibold">Barang {n + 1}</p>
                          <div className="flex">
                            <button type="button" aria-label={`Duplikasi barang ${n + 1}`} disabled={items.fields.length >= 50} onClick={() => items.insert(n + 1, { ...getValues(p) }, { shouldFocus: false })} className="grid h-11 w-11 place-items-center rounded-full hover:bg-black/5"><Copy size={18} aria-hidden /></button>
                            {items.fields.length > 1 && <button type="button" aria-label={`Hapus barang ${n + 1}`} onClick={() => removeRows(n)} className="grid h-11 w-11 place-items-center rounded-full text-primary-dark hover:bg-primary-light"><Trash2 size={18} aria-hidden /></button>}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                          <div className="col-span-2 sm:col-span-6"><Field label="Nama barang" id={`${p}.name`} error={msg(`${p}.name`)}><input className="control" placeholder="Baut M3x30" {...describe(`${p}.name`, msg(`${p}.name`))} {...register(`${p}.name`)} /></Field></div>
                          <div className="sm:col-span-1"><Field label="Jumlah" id={`${p}.qty`} error={msg(`${p}.qty`)}><input inputMode="decimal" className="control tabular" {...describe(`${p}.qty`, msg(`${p}.qty`))} {...register(`${p}.qty`)} /></Field></div>
                          <div className="sm:col-span-2"><Field label="Satuan" id={`${p}.unit`} error={msg(`${p}.unit`)}><input list="satuan" className="control" {...describe(`${p}.unit`, msg(`${p}.unit`))} {...register(`${p}.unit`)} /></Field></div>
                          <div className="col-span-2 sm:col-span-3"><Field label="Harga satuan" id={`${p}.unit_price`} error={msg(`${p}.unit_price`)}>
                            <Controller control={control} name={`${p}.unit_price`} render={({ field }) => <MoneyInput {...describe(`${p}.unit_price`, msg(`${p}.unit_price`))} value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} name={field.name} />} />
                          </Field></div>
                          {notas.length !== 1 && <div className="col-span-2 sm:col-span-6"><Field label="Nota untuk barang ini" id={`${p}.receipt_file_id`} error={msg(`${p}.receipt_file_id`)}>
                            <select className="control" {...describe(`${p}.receipt_file_id`, msg(`${p}.receipt_file_id`))} {...register(`${p}.receipt_file_id`)} value={notas.some((x) => x.id === i?.receipt_file_id) ? i?.receipt_file_id : ""}>
                              <option value="">{notas.length ? "Pilih nota" : "Unggah nota dulu"}</option>
                              {notas.map((x, k) => <option key={x.id} value={x.id}>Nota {k + 1}: {x.name}</option>)}
                            </select>
                          </Field></div>}
                        </div>
                        <p className="tabular mt-3 flex justify-between text-sm"><span className="text-body">Subtotal</span><strong>{rupiah(subtotal(i?.qty ?? "", i?.unit_price ?? 0))}</strong></p>
                      </li>
                    );
                  })}
                </ul>
                <datalist id="satuan">{["pcs", "meter", "set", "pack", "kg", "liter", "lembar", "roll"].map((s) => <option key={s} value={s} />)}</datalist>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button variant="garis" disabled={items.fields.length >= 50} onClick={() => setRows(items.fields.length + 1)}><Plus size={18} aria-hidden />Tambah barang</Button>
                  {undo && <p role="status" className="masuk text-sm text-body">{undo.items.length > 1 ? `${undo.items.length} barang terakhir` : undo.items[0]!.name || "Barang"} dihapus. <button type="button" className="min-h-11 font-semibold text-ink underline underline-offset-4" onClick={() => { items.insert(undo.index, undo.items, { shouldFocus: false }); setUndo(null); }}>Urungkan</button></p>}
                </div>
              </div>
              {split.length > 1 && total > 0 && (
                <div className="rounded-xl bg-canvas p-4 text-sm lg:hidden">
                  <p className="tabular mb-2 flex justify-between gap-3 font-semibold"><span>Dibagi ke {split.length} tim</span><span>{rupiah(total)}</span></p>
                  <ul className="space-y-1.5">{split.map((s) => <li key={s.teamId} className="flex justify-between gap-3"><span className="text-body">{teamName(s.teamId)}</span><span className="tabular">{rupiah(s.amount)}</span></li>)}</ul>
                </div>
              )}
              {!paysNow && <UploadBox uploads={uploads} kind="ACC_KAPTEN" title="Screenshot ACC kapten" error={fileErrors.acc} hint="Tangkapan layar chat yang menunjukkan kapten menyetujui pembelian." />}
              <UploadBox uploads={uploads} kind="INVOICE" max={5} title="Invoice tambahan (opsional)" hint="Lampirkan bila toko memberi invoice terpisah." />
            </div>
          )}

          {step === 2 && (
            <div className="masuk space-y-6">
              {!reimburse && !paysNow && <Notice tone="info" title="Dibayar langsung oleh bendahara">Kamu tidak perlu mengisi rekening. Bendahara memeriksa notanya, lalu mencatat pembayarannya.</Notice>}
              {reimburse && (
                <div className="space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Bank atau e-wallet" id="recipient.bank" error={msg("recipient.bank")}><Controller control={control} name="recipient.bank" render={({ field }) => <BankInput {...describe("recipient.bank", msg("recipient.bank"))} value={field.value} onChange={field.onChange} onBlur={field.onBlur} inputRef={field.ref} name={field.name} />} /></Field>
                    <Field label="Nomor rekening" id="recipient.account" error={msg("recipient.account")} hint={known ? `Kosongkan untuk tetap memakai •••• ${known.last4}.` : undefined}>
                      <input inputMode="numeric" autoComplete="off" className="control tabular" {...describe("recipient.account", msg("recipient.account"), !!known)} {...register("recipient.account")} />
                    </Field>
                  </div>
                  <Field label="Nama pemilik rekening" id="recipient.name" error={msg("recipient.name")}><input className="control" autoComplete="off" {...describe("recipient.name", msg("recipient.name"))} {...register("recipient.name")} /></Field>
                </div>
              )}
              {paysNow && (
                <div className="space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Sumber dana" id="fund_source" error={msg("fund_source")}><input className="control" placeholder="Rekening kas APTRG" {...describe("fund_source", msg("fund_source"))} {...register("fund_source")} /></Field>
                    <Field label="Nominal dibayar" id="payment.amount" error={msg("payment.amount")} hint={v.payment.amount !== undefined && v.payment.amount !== total ? `Berbeda dari total ${rupiah(total)}, akan masuk rekonsiliasi.` : undefined}>
                      <Controller control={control} name="payment.amount" render={({ field }) => <MoneyInput {...describe("payment.amount", msg("payment.amount"), true)} value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} name={field.name} />} />
                    </Field>
                    <Field label="Tanggal bayar" id="payment.paid_on" error={msg("payment.paid_on")}><input type="date" max={wibDate()} className="control tabular" {...describe("payment.paid_on", msg("payment.paid_on"))} {...register("payment.paid_on")} /></Field>
                    <Field label="Nomor referensi" id="payment.reference" optional error={msg("payment.reference")}><input className="control tabular" {...describe("payment.reference", msg("payment.reference"))} {...register("payment.reference")} /></Field>
                  </div>
                  <Field label="Catatan" id="payment.note" optional error={msg("payment.note")}><input className="control" {...describe("payment.note", msg("payment.note"))} {...register("payment.note")} /></Field>
                  <UploadBox uploads={uploads} kind="BUKTI_BAYAR" title="Bukti pembayaran" error={fileErrors.bukti} hint="Struk transfer, QRIS, atau foto bukti tunai." />
                </div>
              )}
              <div className="divide-y divide-line rounded-xl border border-line">
                <Review title="Pembelian" onEdit={() => go(0)}>
                  <p className="font-semibold">{v.buyer_name}, {v.purpose}</p>
                  <p>{v.team_ids.map(teamName).join(", ")}</p>
                  <p className="tabular">Dibeli {v.purchase_date && tanggal(v.purchase_date)} {late && <Badge tone="tunggu">Terlambat</Badge>}</p>
                </Review>
                <Review title="Barang dan bukti" onEdit={() => go(1)}>
                  <ul className="space-y-1">{v.items.map((i, n) => <li key={n} className="flex justify-between gap-3"><span className="min-w-0 break-words">{i.name} <span className="text-body">{i.qty} {i.unit}</span></span><span className="tabular shrink-0">{rupiah(subtotal(i.qty, i.unit_price ?? 0))}</span></li>)}</ul>
                  <p className="mt-2 text-body">{notas.length} nota{!paysNow && ", ACC kapten"}{uploads.of("INVOICE").length > 0 && `, ${uploads.of("INVOICE").length} invoice`}</p>
                </Review>
              </div>
              {duplicate && (
                <div className="space-y-4"><Notice tone="tunggu" title="Cek kemungkinan catatan ganda" live>{problem?.message}</Notice>
                  <Field label="Kenapa ini bukan catatan ganda?" id="duplicate_note" error={msg("duplicate_note")}><input className="control" {...describe("duplicate_note", msg("duplicate_note"))} {...register("duplicate_note")} /></Field></div>
              )}
              {mode !== "staf" && (
                <div className="space-y-3">
                  <p className="text-sm text-body">Data ini hanya dipakai bendahara APTRG {reimburse ? "untuk memeriksa pembelian dan mentransfer dana. Nomor rekening disimpan terenkripsi." : "untuk memeriksa pembelian dan mencatat pembayarannya."}</p>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" {...describe("declared", msg("declared"))} {...register("declared")} />
                    <span className="text-sm font-medium">Data dan bukti yang saya kirim benar, dan pembelian ini belum pernah diajukan.</span>
                  </label>
                  {msg("declared") && <p id="declared-error" className="text-sm font-medium text-primary-dark">{msg("declared")}</p>}
                </div>
              )}
            </div>
          )}

          {problem && problem.code !== "MUNGKIN_GANDA" && <div className="mt-5"><Notice tone="buruk" live>{problem.message}{problem.code === "JARINGAN" && " Mengirim ulang tidak akan membuat pengajuan ganda."}</Notice></div>}
          <div className="mt-6 hidden items-center justify-between lg:flex">
            {step > 0 ? <Button variant="halus" onClick={() => go(step - 1)} disabled={sending}><ArrowLeft size={18} aria-hidden />Kembali</Button> : <span />}
            {main}
          </div>
        </Card>
        <div className={cx("fixed inset-x-0 z-20 border-t border-line bg-surface px-4 pt-3 lg:hidden", mode === "staf" ? "bottom-[calc(4rem+env(safe-area-inset-bottom))] pb-3" : "bottom-0 pb-[max(.75rem,env(safe-area-inset-bottom))]")}>
          <div className="mx-auto flex max-w-xl items-center gap-3">
            {step > 0 && <button type="button" onClick={() => go(step - 1)} disabled={sending} aria-label="Kembali ke langkah sebelumnya" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-edge"><ArrowLeft size={18} aria-hidden /></button>}
            <p className="min-w-0 shrink-0 text-xs text-body">Total<strong className="tabular block text-base text-ink">{rupiah(total)}</strong></p>
            {main}
          </div>
        </div>
      </form>

      <aside aria-label="Ringkasan biaya" className="hidden lg:sticky lg:top-24 lg:block">
        <div className="nota bg-surface px-5 pt-5">
          <p className="font-display text-lg font-bold">Ringkasan biaya</p>
          <ul className="mt-4 max-h-64 space-y-2 overflow-y-auto border-t border-dashed border-edge pt-4 text-sm">
            {v.items.map((i, n) => <li key={n} className="flex justify-between gap-3"><span className="min-w-0 break-words text-body">{i.name || `Barang ${n + 1}`}</span><span className="tabular shrink-0">{rupiah(subtotal(i.qty ?? "", i.unit_price ?? 0))}</span></li>)}
          </ul>
          <p className="mt-4 flex items-baseline justify-between border-t border-dashed border-edge pt-4"><span className="font-semibold">Total</span><span className="tabular font-display text-2xl font-bold">{rupiah(total)}</span></p>
          {split.length > 0 && (
            <div className="mt-4 border-t border-dashed border-edge pt-4 text-sm"><p className="mb-2 font-semibold">Dibebankan ke</p>
              <ul className="space-y-1.5">{split.map((s) => <li key={s.teamId} className="flex justify-between gap-3"><span className="text-body">{teamName(s.teamId)}</span><span className="tabular">{rupiah(s.amount)}</span></li>)}</ul></div>
          )}
        </div>
      </aside>

      <dialog ref={confirm} aria-labelledby="konfirmasi" className="w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-6 backdrop:bg-black/60">
        <h2 id="konfirmasi" className="text-xl font-bold">{mode === "staf" ? "Simpan transaksi ini?" : mode === "revisi" ? "Kirim revisi ini?" : "Kirim pengajuan ini?"}</h2>
        <p className="tabular mt-3 font-display text-3xl font-bold">{rupiah(total)}</p>
        <ul className="mt-3 space-y-1.5 text-sm">{split.map((s) => <li key={s.teamId} className="flex justify-between gap-3"><span className="text-body">{teamName(s.teamId)}</span><span className="tabular">{rupiah(s.amount)}</span></li>)}</ul>
        {reimburse && (
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3 text-sm">
            <div><p className="text-body">Ditransfer ke</p><p className="font-semibold">{v.recipient.bank} <span className="tabular">{showAccount && v.recipient.account ? v.recipient.account : accMasked}</span></p><p>{v.recipient.name}</p></div>
            {v.recipient.account && <button type="button" onClick={() => setShowAccount((s) => !s)} aria-label={showAccount ? "Samarkan rekening" : "Tampilkan rekening"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-black/5">{showAccount ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}</button>}
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2"><Button variant="halus" onClick={() => confirm.current?.close()}>Periksa lagi</Button><Button onClick={send}>{mode === "staf" ? "Simpan" : "Kirim"}</Button></div>
      </dialog>
    </div>
  );
}

function Review({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <section className="p-4 text-sm">
      <div className="mb-1 flex items-center justify-between"><h3 className="font-bold">{title}</h3><button type="button" onClick={onEdit} className="inline-flex min-h-11 items-center gap-1.5 px-2 font-semibold underline underline-offset-4"><Pencil size={15} aria-hidden />Ubah</button></div>
      {children}
    </section>
  );
}
