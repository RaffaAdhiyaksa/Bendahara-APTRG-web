"use client";
import { Camera, FileText, ImagePlus, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, messageOf, post } from "@/lib/client";
import { ACCEPTED_MIME, FILE_KIND, type FileKind, fitScale, MAX_FILE_BYTES, MAX_PDF_BYTES, PDF_TOO_BIG } from "@/lib/domain";
import { Button, cx } from "./ui";

const UNREADABLE = "Foto ini tidak bisa dibuka di perangkatmu. Unggah screenshot fotonya, atau pakai JPG, PNG, WebP, atau PDF.";
export type Scope = "baru" | "revisi" | "staf";
/** `id` tetap selama berkas ada di layar; `fileId` milik server dan berubah saat unggahan diulang. */
export type Upload = { id: string; kind: FileKind; name: string; state: "unggah" | "periksa" | "siap" | "gagal"; progress: number; fileId?: string; preview?: string; error?: string; source?: File };

/** Perkecil foto sebelum dikirim supaya hemat kuota, sekaligus membuang lokasi EXIF. Server mengecilkannya sekali lagi untuk disimpan. */
async function compress(file: File): Promise<File> {
  if (file.type === "application/pdf" || (["image/png", "image/webp"].includes(file.type) && file.size < 1_500_000)) return file;
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = fitScale(img.width, img.height, 2400, 1300);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.88));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}
function put(url: string, file: File, onProgress: (n: number) => void) {
  return new Promise<void>((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("content-type", file.type);
    x.timeout = 180_000;
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? ok() : fail(new ApiError("GAGAL", "Unggahan ditolak. Coba lagi.")));
    x.onerror = x.ontimeout = () => fail(new ApiError("JARINGAN", "Unggahan terputus. Coba lagi."));
    x.send(file);
  });
}

export function useUploads(scope: Scope, initial: Upload[] = []) {
  const [files, setFiles] = useState<Upload[]>(initial);
  const previews = useRef<string[]>([]);
  // Satu per satu sampai alamat unggah didapat: unggahan pertama membuat sesi yang dipakai berkas lain, dan HP tidak membuka banyak foto besar sekaligus.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => { const list = previews.current; return () => list.forEach((u) => URL.revokeObjectURL(u)); }, []);
  const patch = useCallback((id: string, p: Partial<Upload>) => setFiles((l) => l.map((f) => (f.id === id ? { ...f, ...p } : f))), []);

  const send = useCallback(async (id: string, kind: FileKind, source: File) => {
    patch(id, { state: "unggah", progress: 0, error: undefined, fileId: undefined });
    try {
      const prepare = async () => {
        let file: File;
        try { file = await compress(source); } catch { throw new ApiError("BERKAS", UNREADABLE); }
        if (file.type === "application/pdf" && file.size > MAX_PDF_BYTES) throw new ApiError("BERKAS", PDF_TOO_BIG);
        if (file.size > MAX_FILE_BYTES) throw new ApiError("BERKAS", "Berkas lebih dari 10 MB.");
        return { file, s: await post<{ file_id: string; upload_url: string }>("/api/unggah/mulai", { scope, kind, name: file.name.slice(-150), mime: file.type, size: file.size }) };
      };
      const ready = queue.current.then(prepare);
      queue.current = ready.catch(() => { /* galatnya ditampilkan di berkasnya sendiri */ });
      const { file, s } = await ready;
      await put(s.upload_url, file, (progress) => patch(id, { progress }));
      patch(id, { state: "periksa" });
      await post("/api/unggah/selesai", { scope, file_id: s.file_id });
      patch(id, { state: "siap", fileId: s.file_id });
    } catch (e) { patch(id, { state: "gagal", error: messageOf(e) }); }
  }, [patch, scope]);

  const add = useCallback((kind: FileKind, list: FileList | File[]) => {
    const made = [...list].map((source): Upload => {
      // Format foto lain, misalnya HEIC, dicoba diubah ke JPG. Yang tidak bisa dibuka browser ditolak dengan petunjuk.
      const ok = (ACCEPTED_MIME as readonly string[]).includes(source.type) || source.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf])$/i.test(source.name);
      const preview = ok && source.type !== "application/pdf" ? URL.createObjectURL(source) : undefined;
      if (preview) previews.current.push(preview);
      return { id: crypto.randomUUID(), kind, name: source.name, state: ok ? "unggah" : "gagal", progress: 0, preview, source: ok ? source : undefined, error: ok ? undefined : "Format belum didukung. Pakai JPG, PNG, WebP, atau PDF." };
    });
    setFiles((l) => [...l, ...made]);
    for (const m of made) if (m.source) void send(m.id, kind, m.source);
    return made;
  }, [send]);
  const remove = useCallback((f: Upload) => {
    setFiles((l) => l.filter((x) => x.id !== f.id));
    if (f.fileId && f.source) post("/api/unggah/hapus", { scope, file_id: f.fileId }).catch(() => { /* Berkas yatim dibersihkan server dalam 24 jam. */ });
  }, [scope]);
  const retry = useCallback((f: Upload) => { if (f.source) void send(f.id, f.kind, f.source); }, [send]);
  const of = (kind: FileKind) => files.filter((f) => f.kind === kind);
  return { files, of, add, remove, retry, busy: files.some((f) => f.state === "unggah" || f.state === "periksa") };
}
export type Uploads = ReturnType<typeof useUploads>;

export function UploadBox({ uploads, kind, title, hint, error, max = 1, onAdded }: { uploads: Uploads; kind: FileKind; title: string; hint: string; error?: string; max?: number; onAdded?: (u: Upload[]) => void }) {
  const list = uploads.of(kind);
  const gallery = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<Upload | null>(null);
  const pick = (el: HTMLInputElement) => {
    if (el.files?.length) {
      const made = uploads.add(kind, [...el.files].slice(0, Math.max(1, max - list.length + (replacing ? 1 : 0))));
      if (replacing) uploads.remove(replacing);
      setReplacing(null);
      onAdded?.(made);
    }
    el.value = "";
  };
  const errId = `berkas-${kind}-error`;
  return (
    <div role="group" aria-label={title} aria-describedby={error ? errId : undefined}>
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5 text-sm text-body">{hint}</p>
      <ul className="mt-3 space-y-2.5">
        {list.map((f, i) => (
          <li key={f.id} className={cx("masuk flex items-center gap-3 rounded-xl border bg-surface p-2.5", f.state === "gagal" ? "border-primary" : "border-line")}>
            {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau blob lokal */}
            {f.preview ? <img src={f.preview} alt={`Pratinjau ${f.name}`} className="h-16 w-14 shrink-0 rounded-lg border border-line object-cover" /> : <span className="grid h-16 w-14 shrink-0 place-items-center rounded-lg bg-canvas text-body"><FileText size={22} aria-hidden /></span>}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{max > 1 ? `${FILE_KIND[kind]} ${i + 1}: ` : ""}{f.name}</p>
              {(f.state === "unggah" || f.state === "periksa") && (
                <div className="mt-1.5">
                  <div role="progressbar" aria-label={`Mengunggah ${f.name}`} aria-valuenow={f.progress} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-ink transition-[width]" style={{ width: `${f.state === "periksa" ? 100 : f.progress}%` }} /></div>
                  <p className="tabular mt-1 text-xs text-body">{f.state === "periksa" ? "Memeriksa berkas…" : `Mengunggah ${f.progress}%`}</p>
                </div>
              )}
              {f.state === "siap" && <p className="mt-0.5 text-sm text-good">Terunggah</p>}
              {f.state === "gagal" && <p role="alert" className="mt-0.5 text-sm text-primary-dark">{f.error}</p>}
            </div>
            <div className="flex shrink-0 flex-col min-[420px]:flex-row">
              {f.state === "gagal" && f.source && <button type="button" onClick={() => uploads.retry(f)} aria-label={`Coba lagi unggah ${f.name}`} className="grid h-11 w-11 place-items-center rounded-full hover:bg-black/5"><RefreshCw size={18} aria-hidden /></button>}
              {f.state === "siap" && <button type="button" onClick={() => { setReplacing(f); gallery.current?.click(); }} aria-label={`Ganti ${f.name}`} className="grid h-11 w-11 place-items-center rounded-full hover:bg-black/5"><ImagePlus size={18} aria-hidden /></button>}
              <button type="button" onClick={() => uploads.remove(f)} aria-label={`Hapus ${f.name}`} className="grid h-11 w-11 place-items-center rounded-full text-primary-dark hover:bg-primary-light"><Trash2 size={18} aria-hidden /></button>
            </div>
          </li>
        ))}
      </ul>
      {list.length < max && (
        <div className={cx("mt-3 flex flex-wrap gap-2 rounded-xl border border-dashed p-3", error ? "border-primary" : "border-edge")}>
          <Button variant="garis" onClick={() => camera.current?.click()}><Camera size={18} aria-hidden />Ambil foto</Button>
          <Button variant="garis" onClick={() => { setReplacing(null); gallery.current?.click(); }}><ImagePlus size={18} aria-hidden />Pilih berkas</Button>
        </div>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-label={`Kamera ${title}`} onChange={(e) => pick(e.currentTarget)} />
      <input ref={gallery} type="file" accept={ACCEPTED_MIME.join(",")} multiple={max > 1} className="hidden" tabIndex={-1} aria-label={`Berkas ${title}`} onChange={(e) => pick(e.currentTarget)} />
      {error && <p id={errId} role="alert" className="mt-2 text-sm font-medium text-primary-dark">{error}</p>}
    </div>
  );
}
export const Spinner = () => <LoaderCircle size={18} className="animate-spin" aria-hidden />;
