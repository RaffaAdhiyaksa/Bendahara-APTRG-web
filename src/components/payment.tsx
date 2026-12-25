"use client";
import { ExternalLink, Eye } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ApiError, messageOf } from "@/lib/client";
import { rupiah, wibDate } from "@/lib/domain";
import { CopyButton } from "./copy";
import { MoneyInput } from "./money";
import { ActionDialog, useRequest } from "./staff-client";
import { Button, buttonClass, Field, Notice, Problem } from "./ui";
import { REUPLOADING, Spinner, UploadBox, useUploads } from "./uploads";

/** Panel B1: buka rekening (tercatat), transfer di bank, lalu catat buktinya. Tanpa recipient berarti dibayar langsung ke toko. */
export function PaymentPanel({ id, total, recipient, formUrl }: { id: string; total: number; recipient: { bank: string; holder: string; last4: string } | null; formUrl: string | null }) {
  const router = useRouter();
  const request = useRequest();
  const uploads = useUploads("staf");
  const key = useRef("");
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState<number | undefined>(total);
  const [d, set] = useState({ paid_on: wibDate(), reference: "", note: "" });
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const proofName = recipient ? "Bukti transfer" : "Bukti pembayaran";
  const errorOf = (n: string) => problem?.fields.find((f) => f.path === n)?.message;
  const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError("GAGAL", messageOf(e)));
  const reveal = async () => { setProblem(null); try { setAccount((await request<{ account: string }>("/api/bendahara/rekening", { id })).account); } catch (e) { setProblem(asError(e)); } };
  const save = async () => {
    const proof = uploads.of("BUKTI_BAYAR").find((f) => f.state === "siap");
    if (!proof) return setProblem(new ApiError("ISIAN", "", [{ path: "proof_file_id", message: uploads.busy ? "Tunggu unggahan selesai." : `Unggah ${proofName.toLowerCase()}.` }]));
    setBusy(true); setProblem(null); key.current ||= crypto.randomUUID();
    try {
      await request("/api/bendahara/bayar", { transaction_id: id, idempotency_key: key.current, amount: amount ?? 0, ...d, proof_file_id: proof.fileId });
      router.refresh();
    } catch (e) {
      let a = asError(e);
      if (a.code === "SESI_BERAKHIR") { uploads.restart(); a = new ApiError(a.code, REUPLOADING); }
      if (a.code === "JARINGAN") a = new ApiError(a.code, `${a.message} Menyimpan ulang tidak akan mencatat pembayaran dua kali.`);
      setProblem(a); setBusy(false);
    }
  };
  return (
    <div className="space-y-6">
      {recipient ? <div className="rounded-xl bg-canvas p-4">
        <p className="text-sm text-body">Transfer lewat aplikasi bank ke</p>
        <p className="mt-1 font-semibold">{recipient.bank}, {recipient.holder}</p>
        <p className="tabular font-display text-2xl font-bold">{account || `•••• ${recipient.last4}`}</p>
        <div className="mt-3 flex flex-wrap gap-2">{account ? <CopyButton text={account} label="Salin rekening" /> : <Button variant="garis" onClick={reveal}><Eye size={18} aria-hidden />Tampilkan rekening</Button>}<CopyButton text={String(total)} label={`Salin ${rupiah(total)}`} /></div>
        <p className="mt-3 text-sm text-body">Setiap kali rekening dibuka, namamu tercatat di riwayat.</p>
      </div> : <Notice tone="info">Pembelian ini dibayar langsung oleh bendahara. Kalau sudah kamu bayar, cukup catat buktinya. Tidak ada transfer ke pemohon.</Notice>}
      {formUrl ? (
        <Notice tone="info" title="Pakai form bukti transfer B1">
          <p>Isi bukti di form resmi, lalu tekan Baca hasil form di halaman Integrasi.</p>
          <a href={formUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("garis", "mt-3")}><ExternalLink size={18} aria-hidden />Buka form bukti transfer</a>
        </Notice>
      ) : (
        <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h3 className="font-bold">Catat {proofName.toLowerCase()}</h3>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={recipient ? "Nominal ditransfer" : "Nominal dibayar"} id="amount" error={errorOf("amount")} hint={amount !== total ? `Berbeda dari tagihan ${rupiah(total)}, akan masuk rekonsiliasi.` : undefined}><MoneyInput id="amount" value={amount} onChange={setAmount} /></Field>
            <Field label={recipient ? "Tanggal transfer" : "Tanggal bayar"} id="paid_on" error={errorOf("paid_on")}><input id="paid_on" type="date" max={wibDate()} className="control tabular" value={d.paid_on} onChange={(e) => set({ ...d, paid_on: e.target.value })} /></Field>
            <Field label="Nomor referensi" id="reference" optional={!recipient} error={errorOf("reference")} hint={!recipient || d.reference.trim() ? undefined : "Ada di struk transfer. Bila kosong, pembayaran masuk rekonsiliasi."}><input id="reference" className="control tabular" autoComplete="off" value={d.reference} onChange={(e) => set({ ...d, reference: e.target.value })} /></Field>
            <Field label="Catatan" id="note" optional error={errorOf("note")}><input id="note" className="control" value={d.note} onChange={(e) => set({ ...d, note: e.target.value })} /></Field>
          </div>
          <UploadBox uploads={uploads} kind="BUKTI_BAYAR" title={proofName} hint={recipient ? "Struk dari aplikasi bank." : "Struk transfer, QRIS, atau foto bukti tunai."} error={errorOf("proof_file_id")} />
          {problem?.message && !problem.fields.length && <Problem error={problem} />}
          <Button type="submit" disabled={busy || uploads.busy} className="w-full sm:w-auto">{busy && <Spinner />}Simpan pembayaran</Button>
        </form>
      )}
      <ActionDialog action="release" label="Lepas pembayaran ini" title="Lepas pembayaran?" description="Hanya lepas bila kamu yakin belum ada pembayaran yang keluar." args={{ p_id: id }} fields={[{ name: "p_reason", label: "Alasan", type: "textarea" }]} submit="Lepas" variant="halus" />
    </div>
  );
}
