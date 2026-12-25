import { z } from "zod";
import { dateString } from "@/lib/schema";

const opt = <T extends z.ZodType>(s: T) => s.optional().catch(undefined);
/** Filter riwayat dari URL. Nilai asing diabaikan. */
export const filterSchema = z.object({
  kind: opt(z.enum(["REIMBURSE", "LANGSUNG"])), queue: opt(z.enum(["tinjau", "bayar", "rekonsiliasi", "revisi"])),
  period: opt(z.string().regex(/^\d{4}-\d{4}$/)), date_field: opt(z.enum(["purchase", "submitted", "paid"])), from: opt(dateString), to: opt(dateString),
  team: opt(z.string().regex(/^[a-z0-9-]{2,40}$/)), purpose: opt(z.string().trim().min(1).max(100)),
  payment: opt(z.enum(["BELUM_DIBAYAR", "DIPROSES", "PERLU_REKONSILIASI", "DIBAYAR", "DIBATALKAN"])),
  review: opt(z.enum(["MENUNGGU", "PERLU_REVISI", "DISETUJUI", "DITOLAK"])), late: opt(z.enum(["true", "false"])), q: opt(z.string().trim().min(1).max(100)), page: z.coerce.number().int().min(1).max(100_000).optional().catch(1),
});
export type Filters = z.infer<typeof filterSchema>;
export type ListRow = {
  id: string; code: string; kind: string; buyer_name: string; purpose: string; purchase_date: string; first_submitted_at: string; is_late: boolean; total: number;
  amount: number; review_status: string; payment_status: string; payment_mode: string | null; paid_on: string | null; period_id: string; teams: string; claimed_by_name: string | null;
  /** Yang sudah keluar dari kas untuk transaksi ini. */ paid: number | null;
};
export type ListResult = { count: number; /** Tanpa yang ditolak atau dibatalkan. */ sum: number; /** Banyaknya yang ditolak atau dibatalkan. */ void: number; paid: number; page: number; size: number; rows: ListRow[] };
