import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { normalizeWa } from "@/lib/domain";
import type { guestSubmitSchema, recordSchema, reviseSchema } from "@/lib/schema";
import { encrypt, hmac, trackingHash, trackingToken } from "./crypto";
import { profileOf, remember } from "./device";
import { AppError, must } from "./http";
import { serviceClient } from "./supabase";
import { requireSession } from "./uploads";

/** Semua yang tampil setelah kirim berasal dari sini, bukan dari isian di layar. */
export type Receipt = {
  id: string; code: string; kind: string; total: number; is_late: boolean; version: number; submitted_at: string; review_status: string; payment_status: string;
  buyer_name: string; contact_wa: string | null; purchase_date: string; teams: string[]; item_count: number;
};
export type Stored = { receipt: Receipt; stored?: true };
export const ACCOUNT_CONTEXT = "rekening";

type Any = z.infer<typeof guestSubmitSchema> | z.infer<typeof reviseSchema> | z.infer<typeof recordSchema>;
/** Bentuk payload RPC. Total dan alokasi sengaja tidak dikirim; Postgres yang menghitungnya. */
export function toRpcPayload(d: Any, sessionId: string) {
  const recipient = "recipient" in d ? d.recipient : null;
  return {
    ...d, recipient: recipient && {
      bank: recipient.bank, name: recipient.name,
      ...(recipient.account ? { last4: recipient.account.slice(-4), cipher: encrypt(recipient.account, ACCOUNT_CONTEXT) } : {}),
    },
    contact_wa: normalizeWa(d.contact_wa),
    items: d.items.map((i) => ({ ...i, qty: i.qty.replace(",", ".") })),
    upload_session_id: sessionId, payload_hash: hmac("isi", JSON.stringify(d)).toString("hex"),
  };
}

/** Jawaban kiriman pertama bisa hilang di jalan walau datanya sudah tersimpan. Bila kiriman ulangnya ditolak, kembalikan tanda terima yang sudah ada itu. */
export async function orStored(db: SupabaseClient, key: string, send: () => Promise<Receipt>): Promise<Stored> {
  try { return { receipt: await send() }; } catch (e) {
    if (!(e instanceof AppError)) throw e;
    const { data } = await db.rpc("stored_submission", { p_key: key });
    if (!data) throw e;
    return { receipt: data, stored: true };
  }
}
/** Pemohon tidak perlu tahu ID internalnya. */
export const forGuest = ({ receipt, ...rest }: Stored) => { const { id: _id, ...shown } = receipt; void _id; return { ...rest, receipt: shown }; };

export async function submitGuest(d: z.infer<typeof guestSubmitSchema>) {
  const db = serviceClient();
  const token = trackingToken(d.idempotency_key);
  const result = await orStored(db, d.idempotency_key, async () => {
    const p = toRpcPayload(d, (await requireSession("baru")).id);
    if (d.kind === "REIMBURSE" && !d.recipient.account) {
      const old = await profileOf(d.recipient.account_from!);
      if (old.bank?.toLowerCase() !== d.recipient.bank.toLowerCase()) throw new AppError("REKENING_WAJIB", "Bank tujuan berubah. Isi juga nomor rekeningnya.");
      Object.assign(p.recipient!, { last4: old.last4, cipher: old.cipher });
    }
    return must(db.rpc("submit_guest", { p: { ...p, tracking_hash: trackingHash(token) } }));
  });
  await remember(result.receipt.code, token);
  const { data: s } = await db.from("settings").select("treasurer_wa").single();
  return { id: result.receipt.id, ...forGuest(result), token, wa: (s?.treasurer_wa ?? null) as string | null };
}
