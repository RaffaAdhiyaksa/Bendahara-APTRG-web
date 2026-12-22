import "server-only";
import type { z } from "zod";
import { normalizeWa } from "@/lib/domain";
import type { guestSubmitSchema, recordSchema, reviseSchema } from "@/lib/schema";
import { encrypt, formatToken, hmac, trackingHash, trackingToken } from "./crypto";
import { must } from "./http";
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
  const receipt: Receipt = await must(db.rpc("submit_guest", { p: { ...toRpcPayload(d, sessionId), tracking_hash: trackingHash(token) } }));
  const { data: s } = await db.from("settings").select("treasurer_wa").single();
  const { id: _id, ...publicReceipt } = receipt;
  void _id;
  return { receipt: publicReceipt, token: formatToken(token), wa: (s?.treasurer_wa ?? null) as string | null };
}
