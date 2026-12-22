"use client";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { normalizeWa, PAYMENT, REVIEW, rupiah, statusLink, waktu, whatsappMessage, whatsappUrl } from "@/lib/domain";
import { CopyButton } from "./copy";
import type { Submitted, Team } from "./submission-form";
import { Badge, Button, buttonClass, Card, LateBadge, Notice, PageTitle } from "./ui";

export function ReceiptView({ data, teams, revised }: { data: Submitted; teams: Team[]; revised?: boolean }) {
  const { result: { receipt: r, token, wa }, values, note } = data;
  const message = whatsappMessage({ name: values.buyer_name.trim(), code: r.code, teams: values.team_ids.map((id) => teams.find((t) => t.id === id)?.name ?? id), purchaseDate: values.purchase_date, total: r.total, itemCount: values.items.length });
  const link = token ? statusLink(location.origin, r.code, token) : "";
  // Link status ikut dikirim ke bendahara, jadi tetap ada salinannya kalau pemohon lupa menyimpan.
  const forStaff = `${message}\n\nUntuk bendahara: ${location.origin}/bendahara/riwayat?q=${r.code}${link ? `\nLink status saya (jangan diteruskan): ${link}` : ""}`;
  const own = normalizeWa(values.contact_wa);
  return (
    <div className="masuk mx-auto max-w-2xl space-y-5" role="status">
      <PageTitle sub={revised ? "Bendahara akan meninjau ulang. Link status yang lama tetap berlaku." : "Data dan buktimu sudah tersimpan. Bendahara akan meninjaunya."}>{revised ? "Revisi terkirim" : "Pengajuan terkirim"}</PageTitle>
      {note && <Notice tone="tunggu">{note}</Notice>}
      <div className="nota bg-surface px-5 pt-6 sm:px-7">
        <p className="text-sm text-body">Kode pengajuan</p>
        <p className="tabular font-display text-3xl font-bold" data-testid="kode">{r.code}</p>
        <dl className="mt-5 grid gap-3 border-t border-dashed border-edge pt-5 sm:grid-cols-2">
          <div><dt className="text-sm text-body">Total</dt><dd className="tabular text-lg font-bold">{rupiah(r.total)}</dd></div>
          <div><dt className="text-sm text-body">Dikirim pertama kali</dt><dd className="tabular font-semibold">{waktu(r.submitted_at)}</dd></div>
          <div className="sm:col-span-2"><dt className="mb-1 text-sm text-body">Status</dt><dd className="flex flex-wrap gap-2"><Badge tone={REVIEW[r.review_status]!.tone}>{REVIEW[r.review_status]!.label}</Badge><Badge tone={PAYMENT[r.payment_status]!.tone}>{PAYMENT[r.payment_status]!.label}</Badge>{r.is_late && <LateBadge />}</dd></div>
        </dl>
        {link && (
          <div className="mt-5 border-t border-dashed border-edge pt-5">
            <p className="font-semibold">Cek status kapan saja</p>
            <p className="mb-4 mt-0.5 text-sm text-body">Perangkat ini sudah mengingat pengajuanmu, tinggal buka Cek Status. Simpan juga link pribadinya supaya bisa dibuka dari perangkat lain. Siapa pun yang punya link ini bisa mengubah pengajuanmu, jadi kirim hanya ke bendahara.</p>
            <p className="mb-4 text-sm text-body">Kalau bendahara minta perbaikan, tombol Perbaiki pengajuan muncul di Cek Status.</p>
            <div className="flex flex-wrap gap-2">
              {own && <a href={whatsappUrl(own, `Link status reimburse ${r.code} (jangan dibagikan):\n${link}`)} target="_blank" rel="noopener noreferrer" data-testid="simpan-link" className={buttonClass("garis")}><MessageCircle size={18} aria-hidden />Simpan ke WhatsApp-ku</a>}
              <CopyButton text={link} label="Salin link status" />
            </div>
          </div>
        )}
      </div>
      {!revised && (
        <Card title="Kabari bendahara">
          <p className="whitespace-pre-wrap break-words rounded-xl bg-canvas px-4 py-3 text-sm">{forStaff}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {wa ? <a href={whatsappUrl(wa, forStaff)} target="_blank" rel="noopener noreferrer" className={buttonClass()}><MessageCircle size={18} aria-hidden />Buka WhatsApp Bendahara</a> : null}
            <CopyButton text={forStaff} label="Salin pesan" />
          </div>
          <p className="mt-3 text-sm text-body">{wa ? "Pesannya sudah terisi. Kamu tetap perlu menekan Kirim di WhatsApp." : "Nomor WhatsApp bendahara belum diatur di aplikasi. Salin pesan ini dan kirim sendiri ke bendahara."} Kalau batal, pengajuanmu tetap tersimpan.</p>
        </Card>
      )}
      <div className="flex flex-wrap gap-2">{revised ? <a href="/status" className={buttonClass("garis")}>Cek status</a> : <Link href="/status" className={buttonClass("garis")}>Cek status</Link>}<Button variant="halus" onClick={() => location.assign("/")}>Ajukan pembelian lain</Button></div>
    </div>
  );
}
