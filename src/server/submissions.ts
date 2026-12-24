import "server-only";
import type { z } from "zod";
import { normalizeWa } from "@/lib/domain";
import type { guestSubmitSchema, recordSchema, reviseSchema } from "@/lib/schema";
import { encrypt, hmac, trackingHash, trackingToken } from "./crypto";
import { profileOf, remember } from "./device";
import { AppError, must } from "./http";
import { serviceClient } from "./supabase";

export type Receipt = { id: string; code: string; kind: string; total: number; is_late: boolean; version: number; submitted_at: string; review_status: string; payment_status: string };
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

export async function submitGuest(d: z.infer<typeof guestSubmitSchema>, sessionId: string) {
  const db = serviceClient();
  const token = trackingToken(d.idempotency_key);
  const p = toRpcPayload(d, sessionId);
  if (d.kind === "REIMBURSE" && !d.recipient.account) {
    const old = await profileOf(d.recipient.account_from!);
    if (old.bank?.toLowerCase() !== d.recipient.bank.toLowerCase()) throw new AppError("REKENING_WAJIB", "Bank tujuan berubah. Isi juga nomor rekeningnya.");
    Object.assign(p.recipient!, { last4: old.last4, cipher: old.cipher });
  }
  const receipt: Receipt = await must(db.rpc("submit_guest", { p: { ...p, tracking_hash: trackingHash(token) } }));
  await remember(receipt.code, token);
  const { data: s } = await db.from("settings").select("treasurer_wa").single();
  const { id: _id, ...publicReceipt } = receipt;
  void _id;
  return { receipt: publicReceipt, token, wa: (s?.treasurer_wa ?? null) as string | null };
}
