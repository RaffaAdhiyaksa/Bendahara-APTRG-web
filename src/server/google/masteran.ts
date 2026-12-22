import "server-only";
import { type GoogleApi, GoogleError } from "./api";

/** Header yang dibaca dari Masteran pada 22 Desember 2026. Bila berubah, pembacaan berhenti. */
export const FORM_B1_HEADER = ["Cap waktu", "Kode Pengajuan", "Nama Pembeli", "Nominal Ditransfer (Rp)", "Tanggal Transfer", "BUKTIKAN SUDAH TF", "Catatan Transfer (Opsional)"];
export const serialToDate = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);

export type FormPayment = { code: string; name: string; amount: number; paid_on: string; proof_url: string; note: string; reference: string; idempotency_key: string };
/** Baca saja. Tidak ada fungsi tulis ke Masteran di aplikasi ini. */
export async function readFormB1(api: GoogleApi, id: string): Promise<{ rows: FormPayment[]; skipped: number }> {
  const [header = [], ...body] = await api.values(id, "Form_Bendahara1!A1:G", true);
  if (FORM_B1_HEADER.some((h, i) => String(header[i] ?? "").trim() !== h)) throw new GoogleError("Header Form_Bendahara1 berubah. Periksa pemetaan sebelum melanjutkan.", 409);
  const rows: FormPayment[] = [];
  let skipped = 0;
  for (const r of body) {
    const [stamp, code, name, amount, paid, proof, note] = r;
    if (r.every((c) => c === "" || c == null)) continue;
    if (typeof stamp !== "number" || typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0 || typeof paid !== "number" || !String(proof ?? "").startsWith("https://drive.google.com/")) { skipped++; continue; }
    rows.push({ code: String(code).trim().toUpperCase(), name: String(name ?? ""), amount, paid_on: serialToDate(paid), proof_url: String(proof).split(",")[0]!.trim(), note: String(note ?? "").slice(0, 500), reference: "", idempotency_key: `form:${stamp}:${String(code).trim()}` });
  }
  return { rows, skipped };
}
