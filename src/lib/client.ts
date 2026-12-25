import { useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(public code: string, message: string, public fields: { path: string; message: string }[] = []) { super(message); }
}
/** POST JSON. Putus jaringan atau timeout menjadi kode JARINGAN, supaya bisa dicoba lagi dengan kunci yang sama. */
export async function post<T = { ok: true }>(url: string, body: unknown = {}, timeout = 45_000): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch { throw new ApiError("JARINGAN", "Koneksi terputus. Isianmu masih ada, coba lagi."); }
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(d?.code ?? "GAGAL", d?.message ?? "Sistem sedang bermasalah. Coba lagi sebentar.", d?.fields);
  return d as T;
}
const noChange = () => () => {};
/** `false` sampai halaman siap dipakai. Tombol kirim mati dulu, supaya form tidak terkirim mentah oleh browser. */
export const useReady = () => useSyncExternalStore(noChange, () => true, () => false);
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Terjadi galat. Coba lagi.");
