"use client";
import { MessageCircle } from "lucide-react";
import { PAYMENT, REVIEW, rupiah, waktu, whatsappMessage, whatsappUrl } from "@/lib/domain";
import { CopyButton } from "./copy";
import type { Submitted, Team } from "./submission-form";
import { Badge, Button, buttonClass, Card, LateBadge, Notice, PageTitle } from "./ui";

export function ReceiptView({ data, teams, revised }: { data: Submitted; teams: Team[]; revised?: boolean }) {
  const { result: { receipt: r, token, wa }, values, note } = data;
  const message = whatsappMessage({ name: values.buyer_name.trim(), code: r.code, teams: values.team_ids.map((id) => teams.find((t) => t.id === id)?.name ?? id), purchaseDate: values.purchase_date, total: r.total, itemCount: values.items.length });
  return (
    <div className="masuk mx-auto max-w-2xl space-y-5" role="status">
      <PageTitle sub={revised ? "Bendahara akan meninjau ulang. Token pelacakan yang lama tetap berlaku." : "Data dan buktimu sudah tersimpan. Bendahara akan meninjaunya."}>{revised ? "Revisi terkirim" : "Pengajuan terkirim"}</PageTitle>
      {note && <Notice tone="tunggu">{note}</Notice>}
      <div className="nota bg-surface px-5 pt-6 sm:px-7">
        <p className="text-sm text-body">Kode pengajuan</p>
        <p className="tabular font-display text-3xl font-bold" data-testid="kode">{r.code}</p>
        <dl className="mt-5 grid gap-3 border-t border-dashed border-edge pt-5 sm:grid-cols-2">
          <div><dt className="text-sm text-body">Total</dt><dd className="tabular text-lg font-bold">{rupiah(r.total)}</dd></div>
          <div><dt className="text-sm text-body">Dikirim pertama kali</dt><dd className="tabular font-semibold">{waktu(r.submitted_at)}</dd></div>
          <div className="sm:col-span-2"><dt className="mb-1 text-sm text-body">Status</dt><dd className="flex flex-wrap gap-2"><Badge tone={REVIEW[r.review_status]!.tone}>{REVIEW[r.review_status]!.label}</Badge><Badge tone={PAYMENT[r.payment_status]!.tone}>{PAYMENT[r.payment_status]!.label}</Badge>{r.is_late && <LateBadge />}</dd></div>
        </dl>
        {token && (
          <div className="mt-5 border-t border-dashed border-edge pt-5">
            <p className="font-semibold">Simpan token pelacakan ini</p>
            <p className="mt-0.5 text-sm text-body">Token hanya ditampilkan sekali dan dibutuhkan untuk cek status atau revisi. Jangan bagikan ke orang lain.</p>
            <p className="tabular my-3 break-all rounded-xl bg-canvas px-4 py-3 font-semibold tracking-wide" data-testid="token">{token}</p>
            <CopyButton text={`${r.code}\n${token}`} label="Salin kode dan token" />
          </div>
        )}
      </div>
      {!revised && (
        <Card title="Kabari bendahara">
          <p className="whitespace-pre-wrap rounded-xl bg-canvas px-4 py-3 text-sm">{message}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {wa ? <a href={whatsappUrl(wa, message)} target="_blank" rel="noopener noreferrer" className={buttonClass()}><MessageCircle size={18} aria-hidden />Buka WhatsApp Bendahara</a> : null}
            <CopyButton text={message} label="Salin pesan" />
          </div>
          <p className="mt-3 text-sm text-body">{wa ? "Pesannya sudah terisi. Kamu tetap perlu menekan Kirim di WhatsApp." : "Nomor WhatsApp bendahara belum diatur di aplikasi. Salin pesan ini dan kirim sendiri ke bendahara."} Kalau batal, pengajuanmu tetap tersimpan.</p>
        </Card>
      )}
      <div className="flex flex-wrap gap-2"><a href="/status" className={buttonClass("garis")}>Cek status</a><Button variant="halus" onClick={() => location.assign("/")}>Ajukan pembelian lain</Button></div>
    </div>
  );
}
