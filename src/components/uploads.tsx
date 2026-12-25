"use client";
import { Camera, FileText, ImagePlus, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, messageOf, post } from "@/lib/client";
import { ACCEPTED_MIME, FILE_KIND, type FileKind, fitScale, MAX_FILE_BYTES, MAX_PDF_BYTES, PDF_TOO_BIG } from "@/lib/domain";
import { Button, cx } from "./ui";

const UNREADABLE = "Foto ini tidak bisa dibuka di perangkatmu. Unggah screenshot fotonya, atau pakai JPG, PNG, WebP, atau PDF.";
const UNSUPPORTED = "Format belum didukung. Pakai JPG, PNG, WebP, atau PDF.";
export const REUPLOADING = "Sesi unggahnya sudah berakhir, jadi berkasmu sedang diunggah ulang. Tunggu sampai selesai, lalu coba lagi.";
export type Scope = "baru" | "revisi" | "staf";
/** `id` tetap selama berkas ada di layar, juga saat fotonya diganti; `fileId` milik server dan berubah tiap kali diunggah. */
export type Upload = { id: string; kind: FileKind; name: string; state: "unggah" | "periksa" | "siap" | "gagal"; progress: number; fileId?: string; preview?: string; error?: string; source?: File };

/** Browser yang menolak opsi orientasi atau formatnya, misalnya Safari dengan HEIC, masih bisa membukanya lewat elemen gambar. */
async function decode(file: File): Promise<{ img: CanvasImageSource; width: number; height: number; close?: () => void }> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { img, width: img.width, height: img.height, close: () => img.close() };
  } catch {
    const img = new Image(), url = URL.createObjectURL(file);
    img.src = url;
    try { await img.decode(); } finally { URL.revokeObjectURL(url); }
    return { img, width: img.naturalWidth, height: img.naturalHeight };
  }
}
/** Perkecil foto sebelum dikirim supaya hemat kuota, sekaligus membuang lokasi EXIF. Server mengecilkannya sekali lagi untuk disimpan. */
async function compress(file: File): Promise<File> {
  if (file.type === "application/pdf" || (["image/png", "image/webp"].includes(file.type) && file.size < 1_500_000)) return file;
  const { img, width, height, close } = await decode(file);
  const scale = fitScale(width, height, 2400, 1300);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  close?.();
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

  const make = useCallback((id: string, kind: FileKind, source: File): Upload => {
    // Format foto lain, misalnya HEIC, dicoba diubah ke JPG. Yang tidak bisa dibuka browser ditolak dengan petunjuk.
    const ok = (ACCEPTED_MIME as readonly string[]).includes(source.type) || source.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf])$/i.test(source.name);
    if (!ok) return { id, kind, name: source.name, state: "gagal", progress: 0, error: UNSUPPORTED };
    const preview = source.type === "application/pdf" ? undefined : URL.createObjectURL(source);
    if (preview) previews.current.push(preview);
    return { id, kind, name: source.name, state: "unggah", progress: 0, preview, source };
  }, []);
  /** Hapus salinannya di server. Berkas dari versi pengajuan yang lama tidak disentuh. */
  const drop = useCallback((f: Upload) => {
    if (f.fileId && (f.source || scope !== "revisi")) post("/api/unggah/hapus", { scope, file_id: f.fileId }).catch(() => { /* Berkas yatim dibersihkan server dalam 24 jam. */ });
  }, [scope]);

  const add = useCallback((kind: FileKind, list: File[]) => {
    const made = list.map((source) => make(crypto.randomUUID(), kind, source));
    setFiles((l) => [...l, ...made]);
    for (const m of made) if (m.source) void send(m.id, kind, m.source);
    return made;
  }, [make, send]);
  /** Fotonya diganti di tempat, jadi barang yang sudah memilih nota ini tetap terhubung. Mengembalikan pesan bila berkas barunya ditolak. */
  const replace = useCallback((f: Upload, source: File): string | undefined => {
    const made = make(f.id, f.kind, source);
    if (!made.source) return made.error;
    setFiles((l) => l.map((x) => (x.id === f.id ? made : x)));
    drop(f);
    void send(f.id, f.kind, source);
  }, [drop, make, send]);
  const remove = useCallback((f: Upload) => { setFiles((l) => l.filter((x) => x.id !== f.id)); drop(f); }, [drop]);
  const retry = useCallback((f: Upload) => { if (f.source) void send(f.id, f.kind, f.source); }, [send]);
  /** Berkas yang sudah sampai di server sebelum halaman dimuat ulang. Fotonya sendiri tidak pernah disimpan di browser. */
  const restore = useCallback((list: Pick<Upload, "id" | "kind" | "name" | "fileId">[]) => setFiles(list.map((f) => ({ ...f, state: "siap", progress: 100 }))), []);
  /** Sesi unggah di server berakhir: kirim ulang yang fotonya masih ada di halaman ini, sisanya minta dipilih lagi. */
  const restart = () => {
    for (const f of files) {
      if (f.source) void send(f.id, f.kind, f.source);
      else if (scope !== "revisi") patch(f.id, { state: "gagal", fileId: undefined, error: "Sesi unggahnya berakhir. Pilih ulang berkas ini." });
    }
  };
  const of = (kind: FileKind) => files.filter((f) => f.kind === kind);
  return { files, of, add, replace, remove, retry, restore, restart, busy: files.some((f) => f.state === "unggah" || f.state === "periksa") };
}
export type Uploads = ReturnType<typeof useUploads>;

const iconButton = "grid h-11 w-11 place-items-center rounded-full hover:bg-black/5";
export function UploadBox({ uploads, kind, title, hint, error, max = 1, onAdded }: { uploads: Uploads; kind: FileKind; title: string; hint: string; error?: string; max?: number; onAdded?: (u: Upload[]) => void }) {
  const list = uploads.of(kind);
  const gallery = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const target = useRef("");
  const [note, setNote] = useState("");
  // Sasaran "Ganti" selalu ditentukan lagi tiap kali tombolnya ditekan, jadi batal memilih tidak terbawa ke foto berikutnya.
  const open = (el: HTMLInputElement | null, replacing = "") => { target.current = replacing; el?.click(); };
  const pick = (el: HTMLInputElement) => {
    let picked = [...(el.files ?? [])], message = "";
    el.value = "";
    if (!picked.length) return;
    const old = el === gallery.current ? list.find((f) => f.id === target.current) : undefined, room = max - list.length;
    target.current = "";
    if (old) {
      const refused = uploads.replace(old, picked[0]!);
      if (refused) message = `${refused} Berkas yang lama tetap dipakai.`;
      picked = picked.slice(1);
    }
    if (picked.length > room) message = `Maksimal ${max} berkas, jadi ${picked.length - room} yang terakhir tidak ikut.`;
    const made = uploads.add(kind, picked.slice(0, room));
    setNote(message);
    if (made.length) onAdded?.(made);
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
              {f.state === "gagal" && f.source && <button type="button" onClick={() => uploads.retry(f)} aria-label={`Coba lagi unggah ${f.name}`} className={iconButton}><RefreshCw size={18} aria-hidden /></button>}
              {(f.state === "siap" || f.state === "gagal") && <button type="button" onClick={() => open(gallery.current, f.id)} aria-label={`Ganti ${f.name}`} className={iconButton}><ImagePlus size={18} aria-hidden /></button>}
              <button type="button" onClick={() => { setNote(""); uploads.remove(f); }} aria-label={`Hapus ${f.name}`} className="grid h-11 w-11 place-items-center rounded-full text-primary-dark hover:bg-primary-light"><Trash2 size={18} aria-hidden /></button>
            </div>
          </li>
        ))}
      </ul>
      {list.length < max && (
        <div className={cx("mt-3 flex flex-wrap gap-2 rounded-xl border border-dashed p-3", error ? "border-primary" : "border-edge")}>
          <Button variant="garis" onClick={() => open(camera.current)}><Camera size={18} aria-hidden />Ambil foto</Button>
          <Button variant="garis" onClick={() => open(gallery.current)}><ImagePlus size={18} aria-hidden />Pilih berkas</Button>
        </div>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-label={`Kamera ${title}`} onChange={(e) => pick(e.currentTarget)} />
      <input ref={gallery} type="file" accept={ACCEPTED_MIME.join(",")} multiple={max > 1} className="hidden" tabIndex={-1} aria-label={`Berkas ${title}`} onChange={(e) => pick(e.currentTarget)} />
      <p role="status" className={cx("text-sm text-body", note && "mt-2")}>{note}</p>
      {error && <p id={errId} role="alert" className="mt-2 scroll-mt-24 text-sm font-medium text-primary-dark">{error}</p>}
    </div>
  );
}
export const Spinner = () => <LoaderCircle size={18} className="animate-spin" aria-hidden />;
