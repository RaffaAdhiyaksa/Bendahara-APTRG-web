"use client";
import { ScanText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { messageOf } from "@/lib/client";
import { compareNota, type NotaReading, rupiah, tanggal } from "@/lib/domain";
import { useRequest } from "./staff-client";
import { Button, Notice } from "./ui";
import { type Scope, Spinner, type Upload } from "./uploads";

/** Tiga sekaligus: cukup cepat tanpa membuat layanannya menolak karena terlalu ramai. */
async function eachThree<T>(list: T[], run: (x: T) => Promise<void>) {
  const queue = [...list], work = async () => { for (let x = queue.shift(); x !== undefined; x = queue.shift()) await run(x); };
  await Promise.all([work(), work(), work()]);
}
const isPdf = (f: Upload) => /\.pdf$/i.test(f.name) || f.source?.type === "application/pdf";
export type Readings = Record<string, NotaReading>;

/** Isi daftar barang dari foto nota. `readings` memakai ID berkas di server, jadi foto yang diganti dianggap belum dibaca. */
export function NotaReader({ scope, notas, readings, onRead, date, onDate, total }: {
  scope: Scope; notas: Upload[]; readings: Readings; onRead: (found: { nota: Upload; reading: NotaReading }[]) => void; date: string; onDate: (d: string) => void; total: number;
}) {
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = notas.filter((f) => f.state === "siap" && !isPdf(f)), unread = ready.filter((f) => !readings[f.fileId!]), done = ready.filter((f) => readings[f.fileId!]);
  const seen = compareNota(done.map((f) => readings[f.fileId!]!), { total, purchase_date: date });
  const blind = done.filter((f) => !readings[f.fileId!]!.readable).map((f) => notas.indexOf(f) + 1), whole = done.length === notas.length && !blind.length;
  const read = async () => {
    setBusy(true); setError("");
    const found: { nota: Upload; reading: NotaReading }[] = [];
    await eachThree(unread, async (nota) => {
      try { found.push({ nota, reading: await request<NotaReading>("/api/nota", { scope, file_id: nota.fileId }, 58_000) }); } catch (e) { setError(messageOf(e)); }
    });
    onRead(found.sort((a, b) => notas.indexOf(a.nota) - notas.indexOf(b.nota)));
    setBusy(false);
  };
  if (!ready.length) return null;
  return (
    <section aria-label="Isi otomatis dari foto nota" className="masuk space-y-3 rounded-xl border border-line bg-canvas p-4">
      {unread.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-sm text-sm"><strong className="block">Isi barang dari foto nota</strong><span className="text-body">Fotonya dikirim ke layanan AI untuk dibaca. Hasilnya bisa salah, jadi cek lagi sebelum dikirim.</span></p>
          <Button variant="gelap" disabled={busy} onClick={() => void read()}>{busy ? <><Spinner />Membaca nota…</> : <><ScanText size={18} aria-hidden />{done.length ? "Baca nota baru" : "Baca nota"}</>}</Button>
        </div>
      )}
      {error && <Notice tone="buruk" live>{error}</Notice>}
      <div role="status" className="space-y-3 empty:hidden">
        {blind.length > 0 && <Notice tone="tunggu">Nota {blind.join(", ")} belum terbaca. Foto ulang lebih dekat, atau isi sendiri barangnya.</Notice>}
        {done.length > blind.length && (whole && seen.total === null ? <Notice tone="tunggu">Barang sudah diisi, tapi total akhirnya tidak terlihat di foto. Samakan sendiri dengan notanya.</Notice>
          : whole && seen.total !== total ? <Notice tone="tunggu" title="Jumlahnya belum sama dengan nota">Total di nota {rupiah(seen.total!)}, jumlah barang di bawah {rupiah(total)}. Cek barang yang kurang, dobel, atau dapat diskon.</Notice>
          : whole ? <Notice tone="baik">Jumlah barang sama dengan total di nota, {rupiah(total)}. Cek lagi nama dan jumlahnya.</Notice>
          : <Notice tone="info">Barang dari {done.length - blind.length} nota sudah diisi. Cek lagi nama, jumlah, dan harganya.</Notice>)}
        {seen.dates.length > 0 && <Notice tone="tunggu" title="Tanggalnya beda dengan nota">Di nota {seen.dates.map((d) => tanggal(d)).join(" dan ")}, yang kamu isi {tanggal(date)}. {seen.dates.length === 1 && <button type="button" onClick={() => onDate(seen.dates[0]!)} className="min-h-11 font-semibold underline underline-offset-4">Pakai tanggal nota</button>}</Notice>}
      </div>
    </section>
  );
}

/** Untuk peninjau: baca nota yang belum sempat dibaca pengirimnya. */
export function ReadNotaButton({ files }: { files: string[] }) {
  const request = useRequest(), router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    await eachThree(files, async (file_id) => { try { await request("/api/bendahara/nota", { file_id }, 58_000); } catch (e) { setError(messageOf(e)); } });
    router.refresh();
    setBusy(false);
  };
  return <div className="space-y-2"><Button variant="garis" className="w-full" disabled={busy} onClick={() => void run()}>{busy ? <><Spinner />Membaca nota…</> : <><ScanText size={18} aria-hidden />Cocokkan dengan foto nota</>}</Button>{error && <Notice tone="buruk" live>{error}</Notice>}</div>;
}
