"use client";
import { ChevronLeft, ChevronRight, ExternalLink, FileText, X, ZoomIn } from "lucide-react";
import { useRef, useState } from "react";
import { rupiah } from "@/lib/domain";
import { buttonClass, cx } from "./ui";

export type Proof = { id: string; label: string; image: boolean; items: { name: string; detail: string; subtotal: number }[] };
const src = (f: Proof) => `/api/bendahara/berkas/${f.id}`;

/** Foto bukti dibuka di halaman yang sama, berdampingan dengan barang yang memakai nota itu. PDF tetap di tab baru. */
export function Proofs({ files }: { files: Proof[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [zoom, setZoom] = useState(false);
  const images = files.filter((f) => f.image), now = at === null ? null : images[at];
  const show = (n: number) => { setZoom(false); setAt((n + images.length) % images.length); };
  const tile = "block w-full overflow-hidden rounded-xl border border-line text-left hover:border-ink";
  const caption = (f: Proof) => <span className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold">{f.label}{f.image ? <ZoomIn size={15} aria-hidden /> : <ExternalLink size={15} aria-hidden />}</span>;
  const nav = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-edge hover:border-ink";
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">{files.map((f) => (
        <li key={f.id}>{f.image
          ? <button type="button" aria-label={`Lihat ${f.label}`} className={tile} onClick={() => { show(images.indexOf(f)); dialog.current?.showModal(); }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- bukti privat, tidak boleh lewat cache pengoptimal gambar */}
            <img src={src(f)} alt="" loading="lazy" className="h-36 w-full bg-canvas object-cover" />{caption(f)}</button>
          : <a href={src(f)} target="_blank" rel="noopener noreferrer" className={tile}><span className="grid h-36 place-items-center bg-canvas"><FileText size={32} aria-hidden /></span>{caption(f)}</a>}</li>))}</ul>
      <dialog ref={dialog} aria-labelledby="bukti-judul" onClose={() => setAt(null)} onKeyDown={(e) => { if (at === null || images.length < 2) return; if (e.key === "ArrowRight") show(at + 1); if (e.key === "ArrowLeft") show(at - 1); }}
        className="h-dvh max-h-none w-screen max-w-none bg-surface backdrop:bg-black/60 sm:h-[94dvh] sm:w-[min(76rem,calc(100vw-2rem))] sm:rounded-2xl">
        {now && (
          <div className="flex h-full flex-col">
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <h2 id="bukti-judul" aria-live="polite" className="min-w-0 flex-1 truncate text-lg font-bold">{now.label}{images.length > 1 && <span className="tabular ml-2 text-sm font-normal text-body">{at! + 1} dari {images.length}</span>}</h2>
              {images.length > 1 && <><button type="button" className={nav} aria-label="Bukti sebelumnya" onClick={() => show(at! - 1)}><ChevronLeft size={20} aria-hidden /></button><button type="button" className={nav} aria-label="Bukti berikutnya" onClick={() => show(at! + 1)}><ChevronRight size={20} aria-hidden /></button></>}
              <button type="button" className={nav} aria-label="Tutup" onClick={() => dialog.current?.close()}><X size={20} aria-hidden /></button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <button type="button" aria-label={zoom ? "Kecilkan foto" : "Perbesar foto"} onClick={() => setZoom(!zoom)} className={cx("relative min-h-0 flex-1 bg-canvas", zoom ? "cursor-zoom-out overflow-auto text-left" : "cursor-zoom-in overflow-hidden")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- bukti privat, tidak boleh lewat cache pengoptimal gambar */}
                <img key={now.id} src={src(now)} alt={now.label} className={zoom ? "w-[220%] max-w-none sm:w-[160%]" : "absolute inset-0 h-full w-full object-contain"} />
              </button>
              <div className="max-h-[34dvh] shrink-0 overflow-y-auto border-t border-line p-4 text-sm lg:max-h-none lg:w-80 lg:border-l lg:border-t-0">
                {now.items.length > 0 && <><h3 className="mb-2 font-bold">Barang di nota ini</h3>
                  <ul className="divide-y divide-line">{now.items.map((i, n) => <li key={n} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words"><span className="block font-semibold">{i.name}</span><span className="tabular text-body">{i.detail}</span></span><span className="tabular shrink-0 font-semibold">{rupiah(i.subtotal)}</span></li>)}</ul>
                  <p className="tabular mb-4 flex justify-between border-t border-ink pt-2 font-bold"><span>Jumlah</span><span>{rupiah(now.items.reduce((s, i) => s + i.subtotal, 0))}</span></p></>}
                <a href={src(now)} target="_blank" rel="noopener noreferrer" className={buttonClass("garis", "w-full")}>Buka di tab baru<ExternalLink size={15} aria-hidden /></a>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
