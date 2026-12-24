import { z } from "zod";
import { newsMessage, statusLink, whatsappUrl } from "@/lib/domain";
import { uuid } from "@/lib/schema";
import { trackingHash, trackingToken } from "@/server/crypto";
import { AppError, mutation, must } from "@/server/http";
import { requireTreasurer } from "@/server/staff";
import { serviceClient } from "@/server/supabase";

type Row = {
  code: string; kind: string; created_by: string | null; buyer_name: string; contact_wa: string | null; total: number; review_status: string; payment_status: string; review_reason: string | null;
  transaction_secrets: { idempotency_key: string; tracking_hash: string | null }; payments: { paid_on: string; status: string }[];
};
/** Siapkan pesan WhatsApp untuk pemohon beserta link statusnya. Pemegang link bisa merevisi, jadi peran lihat saja tidak boleh mendapatkannya. */
export const POST = mutation(async (raw, req) => {
  const staff = await requireTreasurer();
  const { id } = z.object({ id: uuid }).parse(raw);
  const db = serviceClient();
  const t = await must(db.from("transactions").select("code, kind, created_by, buyer_name, contact_wa, total, review_status, payment_status, review_reason, transaction_secrets(idempotency_key, tracking_hash), payments(paid_on, status)").eq("id", id).maybeSingle()) as unknown as Row | null;
  if (!t || (t.kind === "LANGSUNG" && t.created_by)) throw new AppError("TIDAK_DITEMUKAN", "Pengajuan tidak ditemukan.", 404);
  const token = trackingToken(t.transaction_secrets.idempotency_key), hash = trackingHash(token);
  // Catatan lama atau TOKEN_SECRET yang diganti: samakan sidik jarinya supaya link baru berlaku.
  if (t.transaction_secrets.tracking_hash !== hash) await must(db.from("transaction_secrets").update({ tracking_hash: hash }).eq("transaction_id", id).select("transaction_id"));
  const text = newsMessage({
    name: t.buyer_name, code: t.code, total: t.total, review: t.review_status, payment: t.payment_status, reason: t.review_reason,
    paidOn: t.payments.find((p) => p.status === "TERKONFIRMASI")?.paid_on ?? null, link: statusLink(req.headers.get("origin")!, t.code, token),
  });
  await must(db.rpc("log_event", { p_action: "KABAR_DISIAPKAN", p_entity: "transaksi", p_id: id, p_actor: staff.id }));
  return { text, url: t.contact_wa ? whatsappUrl(t.contact_wa, text) : null };
});
