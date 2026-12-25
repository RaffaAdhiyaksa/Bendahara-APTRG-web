// Aturan murni yang dipakai browser dan server. Keputusan akhir selalu dihitung ulang di Postgres.

export const DEADLINE_DAYS = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** PDF tidak bisa dikecilkan seperti foto, jadi batasnya lebih rendah. */
export const MAX_PDF_BYTES = 3 * 1024 * 1024;
export const PDF_TOO_BIG = "PDF lebih dari 3 MB. Unggah foto atau screenshot halamannya saja.";
/** Jatah penyimpanan paket gratis Supabase. */
export const STORAGE_LIMIT = 1024 ** 3;
export type StorageUsage = { bytes: number; files: number };
export const STORAGE_WARN = 0.8;
/** Skala pengecil foto. Sisi pendek ikut dijaga supaya struk dan screenshot panjang tidak menyempit sampai tak terbaca. */
export const fitScale = (w: number, h: number, long: number, short: number) => Math.min(1, Math.max(long / Math.max(w, h), short / Math.min(w, h)), 12_000 / Math.max(w, h));
export const ACCEPTED_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type Mime = (typeof ACCEPTED_MIME)[number];

/** Bagi rata; sisa Rp1 diberikan menurut urutan ID tim (sama dengan app.split_amount). */
export function splitByTeam(total: number, teamIds: string[]): { teamId: string; amount: number }[] {
  const ids = [...new Set(teamIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const n = ids.length;
  return ids.map((teamId, i) => ({ teamId, amount: Math.floor(total / n) + (i < total % n ? 1 : 0) }));
}

/** Jumlah boleh sampai tiga desimal, ditulis dengan koma atau titik. */
export const QTY_PATTERN = /^\d{1,6}([.,]\d{1,3})?$/;

/** Subtotal bulat (setengah ke atas) lewat BigInt, sehingga tidak ada galat pecahan biner. */
export function subtotal(qty: string, unitPrice: number): number {
  if (!QTY_PATTERN.test(qty.trim()) || !Number.isSafeInteger(unitPrice) || unitPrice < 0) return 0;
  const [whole = "0", frac = ""] = qty.trim().replace(",", ".").split(".");
  const milli = BigInt(whole + frac.padEnd(3, "0"));
  return Number((milli * BigInt(unitPrice) + 500n) / 1000n);
}

const wib = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
/** Tanggal kalender WIB (YYYY-MM-DD) untuk sebuah waktu. */
export const wibDate = (at: Date = new Date()): string => wib.format(at);

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const deadlineFor = (purchaseDate: string) => addDays(purchaseDate, DEADLINE_DAYS);
export const isLate = (purchaseDate: string, submittedAt: Date = new Date()) => wibDate(submittedAt) > deadlineFor(purchaseDate);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const angka = new Intl.NumberFormat("id-ID");
export const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${angka.format(Math.abs(n))}`;
export const number = (n: number) => angka.format(n);
const tgl = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const tanggal = (date: string) => tgl.format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
const wkt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
export const waktu = (iso: string) => `${wkt.format(new Date(iso))} WIB`;

/** 0812…, +62 812…, atau 62812… menjadi 62812…; selain itu null. */
export function normalizeWa(input: string): string | null {
  let d = input.replace(/[^\d]/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return /^628\d{7,12}$/.test(d) ? d : null;
}

/** Pembelian langsung (kode PL-) dibayar bendahara, jadi tidak punya rekening tujuan dan tidak kena batas 5 hari. */
export const isDirect = (code: string) => code.startsWith("PL-");
const jenis = (code: string) => (isDirect(code) ? "pembelian langsung" : "reimburse");
export function whatsappMessage(p: { name: string; code: string; teams: string[]; purchaseDate: string; total: number; itemCount: number }) {
  return `Halo Bendahara APTRG, saya ${p.name} mengajukan ${jenis(p.code)} ${p.code} untuk ${p.teams.join(", ")} pada ${tanggal(p.purchaseDate)}. Total ${rupiah(p.total)} untuk ${p.itemCount} jenis barang. Mohon dicek di dashboard. Terima kasih.`;
}
/** Link status pribadi. Token ada di fragmen (#), jadi tidak ikut terkirim ke server atau log saat halaman dibuka. */
export const statusLink = (origin: string, code: string, token: string) => `${origin}/status#${code}.${token}`;
/** Kabar untuk pemohon sesuai keadaan pengajuannya. */
export function newsMessage(p: { name: string; code: string; total: number; review: string; payment: string; reason: string | null; paidOn: string | null; link: string }) {
  const isi = p.payment === "DIBAYAR" ? `sudah dibayar${p.paidOn ? ` pada ${tanggal(p.paidOn)}` : ""}. ${isDirect(p.code) ? "Kamu tidak perlu melakukan apa-apa lagi." : "Silakan cek rekeningmu."}`
    : p.review === "PERLU_REVISI" ? `perlu diperbaiki. Catatan bendahara: ${p.reason ?? "-"} Buka link di bawah lalu tekan Perbaiki pengajuan.`
    : p.review === "DITOLAK" ? `tidak bisa disetujui. Alasan: ${p.reason ?? "-"}`
    : p.review === "DISETUJUI" ? "sudah disetujui dan sedang menunggu pembayaran."
    : "sudah masuk dan sedang ditinjau.";
  return `Halo ${p.name}, ${jenis(p.code)} ${p.code} sebesar ${rupiah(p.total)} ${isi}\n\nCek status: ${p.link}`;
}
export const whatsappUrl = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

export type Status = {
  code: string; purpose?: string; total: number; is_late: boolean; submitted_at: string; updated_at: string; review_status: string; payment_status: string; reason: string | null; paid_on: string | null;
};
export type SavedProfile = { code: string; buyer_name: string; contact_wa: string | null; team_ids: string[]; account: { bank: string; name: string; last4: string } | null };

export type Tone = "netral" | "tunggu" | "baik" | "buruk" | "info";
export const REVIEW: Record<string, { label: string; tone: Tone }> = {
  MENUNGGU: { label: "Menunggu ditinjau", tone: "tunggu" },
  PERLU_REVISI: { label: "Perlu revisi", tone: "tunggu" },
  DISETUJUI: { label: "Disetujui", tone: "baik" },
  DITOLAK: { label: "Ditolak", tone: "buruk" },
};
export const PAYMENT: Record<string, { label: string; tone: Tone }> = {
  BELUM_DIBAYAR: { label: "Belum dibayar", tone: "netral" },
  DIPROSES: { label: "Sedang dibayar", tone: "info" },
  PERLU_REKONSILIASI: { label: "Perlu rekonsiliasi", tone: "buruk" },
  DIBAYAR: { label: "Dibayar", tone: "baik" },
  DIBATALKAN: { label: "Dibatalkan", tone: "netral" },
};
export const SYNC: Record<string, { label: string; tone: Tone }> = {
  MENUNGGU: { label: "Menunggu sinkronisasi", tone: "netral" },
  DIKERJAKAN: { label: "Sedang disinkronkan", tone: "info" },
  SELESAI: { label: "Tersinkron ke staging", tone: "baik" },
  GAGAL: { label: "Sinkronisasi gagal", tone: "buruk" },
};
export const ISSUE: Record<string, string> = {
  NOMINAL_BEDA: "Nominal transfer berbeda dari tagihan",
  TANGGAL_JANGGAL: "Tanggal bayar lebih awal dari tanggal beli",
  TANPA_REFERENSI: "Nomor referensi kosong",
  REFERENSI_GANDA: "Nomor referensi sudah dipakai pembayaran lain",
  PENERIMA_BEDA: "Nama di form B1 berbeda dari nama pembeli",
};
export const CATEGORY: Record<string, string> = { SALDO_AWAL: "Saldo awal", PEMASUKAN: "Pemasukan", REIMBURSE: "Reimburse", LANGSUNG: "Pembelian langsung" };
export const INCOME: Record<string, { label: string; tone: Tone }> = {
  MENUNGGU: { label: "Menunggu verifikasi", tone: "tunggu" }, TERVERIFIKASI: { label: "Terverifikasi", tone: "baik" }, DIBATALKAN: { label: "Dibatalkan", tone: "netral" },
};
export const KIND: Record<string, string> = { REIMBURSE: "Reimburse", LANGSUNG: "Langsung" };
export const FILE_KIND: Record<string, string> = { NOTA: "Nota", ACC_KAPTEN: "ACC kapten", INVOICE: "Invoice", BUKTI_BAYAR: "Bukti bayar" };
export type FileKind = "NOTA" | "ACC_KAPTEN" | "INVOICE" | "BUKTI_BAYAR";
export const ROLE: Record<string, string> = { B1: "Bendahara 1", B2: "Bendahara 2", LIHAT: "Lihat saja" };
export const PERMISSION: Record<string, string> = {
  tinjau: "Meninjau pengajuan", bayar: "Memproses pembayaran", lihat_rekening: "Melihat nomor rekening", catat: "Mencatat transaksi",
  anggaran: "Mengatur kas dan anggaran", rekonsiliasi: "Rekonsiliasi dan mutasi", konfigurasi: "Mengatur aplikasi",
};
export const ACTION: Record<string, string> = {
  DIAJUKAN: "Diajukan", DIREVISI: "Direvisi pemohon", DISETUJUI: "Disetujui", PERLU_REVISI: "Diminta revisi", DITOLAK: "Ditolak",
  KEPUTUSAN_TERLAMBAT: "Keputusan keterlambatan", MULAI_BAYAR: "Pembayaran diambil", LEPAS_BAYAR: "Pembayaran dilepas", DIBAYAR: "Dibayar",
  PERLU_REKONSILIASI: "Masuk rekonsiliasi", REKONSILIASI_TERIMA: "Pembayaran diterima", REKONSILIASI_BATALKAN: "Pembayaran dibatalkan",
  PEMBAYARAN_DIBALIK: "Jurnal pembalik dibuat", LIHAT_REKENING: "Nomor rekening dibuka", DIBATALKAN_PEMOHON: "Dibatalkan pemohon", KABAR_DISIAPKAN: "Kabar ke pemohon disiapkan",
};

/** Sel CSV aman: kutip ganda di-escape dan awalan formula dinetralkan. */
export function csvCell(v: string | number | null | undefined): string {
  if (typeof v === "number") return String(v);
  const s = v ?? "";
  return `"${(/^[\s]*[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
}
