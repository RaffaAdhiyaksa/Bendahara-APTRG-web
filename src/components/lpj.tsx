"use client";
import { Printer } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button, Notice } from "./ui";
import { Spinner } from "./uploads";

type Mark = (id: string, ok: boolean) => void;
const Marks = createContext<Mark>(() => {});

/** Tombol cetak baru aktif setelah semua bukti selesai dimuat, supaya tidak ada foto kosong di PDF. */
export function PrintGate({ total, children }: { total: number; children: ReactNode }) {
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const mark = useCallback<Mark>((id, ok) => setSeen((s) => (s[id] === ok ? s : { ...s, [id]: ok })), []);
  const done = Object.keys(seen).length, failed = Object.values(seen).filter((ok) => !ok).length, ready = done >= total;
  return (
    <Marks value={mark}>
      <div className="mb-6 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!ready} onClick={() => window.print()}><Printer size={18} aria-hidden />Cetak atau simpan PDF</Button>
          <p role="status" className="tabular flex items-center gap-2 text-sm text-body">{ready ? (total ? `${total - failed} dari ${total} bukti siap dicetak.` : "Tidak ada bukti di rentang ini.") : <><Spinner />Memuat bukti {done} dari {total}…</>}</p>
        </div>
        <p className="text-sm text-body">Di jendela cetak, pilih tujuan <strong>Simpan sebagai PDF</strong> dan kertas A4.{total > 150 && " Buktinya banyak, jadi cetak per bulan supaya filenya ringan."}</p>
        {ready && failed > 0 && <Notice tone="buruk" live>{failed} bukti gagal dimuat dan ditandai di dalam laporan. Muat ulang halaman ini sebelum mencetak.</Notice>}
      </div>
      {children}
    </Marks>
  );
}

export function Evidence({ id, src, label, pdf }: { id: string; src: string; label: string; pdf: boolean }) {
  const mark = useContext(Marks);
  const [failed, setFailed] = useState(false);
  const settle = useCallback((ok: boolean) => { mark(id, ok); setFailed(!ok); }, [id, mark]);
  return (
    <figure className="break-inside-avoid">
      <figcaption className="mb-1 text-xs font-semibold">{label}</figcaption>
      {failed ? <p className="grid h-24 place-items-center border border-dashed border-edge px-3 text-center text-xs">Bukti ini gagal dimuat. Berkas aslinya ada di aplikasi.</p>
        : pdf ? <PdfPages src={src} label={label} settle={settle} /> : <Photo src={src} label={label} settle={settle} />}
    </figure>
  );
}
function Photo({ src, label, settle }: { src: string; label: string; settle: (ok: boolean) => void }) {
  const img = useRef<HTMLImageElement>(null);
  // Foto bisa selesai dimuat sebelum React siap mendengar kejadiannya.
  useEffect(() => { const i = img.current; if (i?.complete) settle(i.naturalWidth > 0); }, [settle]);
  // eslint-disable-next-line @next/next/no-img-element -- bukti privat, tidak boleh lewat cache pengoptimal gambar
  return <img ref={img} src={src} alt={label} onLoad={() => settle(true)} onError={() => settle(false)} className="max-h-[23cm] w-full border border-line object-contain object-top" />;
}

const MAX_PAGES = 10;
type Pdf = typeof import("pdfjs-dist");
let library: Promise<Pdf> | undefined;
/** Pembaca PDF hanya diunduh kalau memang ada bukti berupa PDF. */
const loadPdf = () => (library ??= (async () => {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs") as unknown as Pdf;
  lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url), { type: "module" });
  return lib;
})());
function PdfPages({ src, label, settle }: { src: string; label: string; settle: (ok: boolean) => void }) {
  const [pages, setPages] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  useEffect(() => {
    let stop = false;
    const made: string[] = [];
    void (async () => {
      try {
        const doc = await (await loadPdf()).getDocument({ url: src, useSystemFonts: true }).promise;
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
          const page = await doc.getPage(n), base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 1400 / Math.max(base.width, base.height) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
          await page.render({ canvas, viewport }).promise;
          const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
          if (!blob) throw new Error("kanvas");
          made.push(URL.createObjectURL(blob));
        }
        if (!stop) { setPages([...made]); setCount(doc.numPages); }
        await doc.loadingTask.destroy();
      } catch { if (!stop) settle(false); }
    })();
    return () => { stop = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [src, settle]);
  const drawn = useRef(0);
  const total = useMemo(() => pages.length, [pages]);
  return (
    <div className="space-y-2">
      {pages.map((u, n) => (
        // eslint-disable-next-line @next/next/no-img-element -- halaman PDF yang digambar di perangkat
        <img key={u} src={u} alt={`${label}, halaman ${n + 1}`} onLoad={() => { if (++drawn.current >= total) settle(true); }} onError={() => settle(false)} className="max-h-[23cm] w-full break-inside-avoid border border-line object-contain object-top" />
      ))}
      {count > MAX_PAGES && <p className="text-xs">Halaman {MAX_PAGES + 1} sampai {count} ada di berkas aslinya di aplikasi.</p>}
    </div>
  );
}
