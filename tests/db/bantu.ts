import { randomUUID } from "node:crypto";
import pg from "pg";
import { BASE, TEST_DB } from "./siapkan";

// bigint dibaca sebagai number; semua nominal uji jauh di bawah batas aman.
pg.types.setTypeParser(20, Number);
export const pool = new pg.Pool({ connectionString: `${BASE}/${TEST_DB}`, max: 10 });
export const q = async <T = Record<string, never>>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];

type Who = { sub?: string; aal?: string; role?: "anon" | "authenticated" | "service_role" };
/** Jalankan satu query sebagai peran klien, seperti yang dilakukan PostgREST. */
export async function as<T = unknown>(who: Who, sql: string, args: unknown[] = []): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who.sub, aal: who.aal ?? "aal1" })]);
    await c.query(`set local role ${who.role ?? "authenticated"}`);
    const r = await c.query(sql, args);
    await c.query("commit");
    return (r.rows[0] ? Object.values(r.rows[0])[0] : null) as T;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
export async function staff(role: "B1" | "B2" | "LIHAT", name: string) {
  const [u] = await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [`${name}@uji.test`]);
  await q("insert into public.profiles (user_id, username, display_name, role) values ($1, $2, $3, $4)", [u!.id, name, `Uji ${name}`, role]);
  return { sub: u!.id };
}
export async function session(createdBy: string | null = null) {
  const [s] = await q<{ id: string }>("insert into public.upload_sessions (token_hash, created_by, expires_at) values ($1, $2, now() + interval '1 hour') returning id", [randomUUID(), createdBy]);
  return s!.id;
}
export async function file(sessionId: string, kind: string) {
  const id = randomUUID();
  await q("insert into public.files (id, upload_session_id, kind, status, storage_path, original_name, mime, size_bytes, md5, sha256) values ($1, $2, $3, 'TERVERIFIKASI', $4, 'uji.png', 'image/png', 10, 'm', $5)", [id, sessionId, kind, `${sessionId}/${id}`, id]);
  return id;
}
export const today = async () => (await q<{ d: string }>("select app.wib_date(now())::text d"))[0]!.d;

type Opt = { total?: number; teams?: string[]; date?: string; buyer?: string; late_reason?: string; key?: string; sessionId?: string; createdBy?: string | null };
export async function payload(o: Opt = {}) {
  const s = o.sessionId ?? (await session(o.createdBy ?? null));
  return {
    idempotency_key: o.key ?? randomUUID(), payload_hash: "hash", tracking_hash: randomUUID(), upload_session_id: s, buyer_name: o.buyer ?? `Pembeli ${randomUUID().slice(0, 6)}`,
    contact_wa: "6281200000000", purpose: "Suku cadang uji", team_ids: o.teams ?? ["fw"], purchase_date: o.date ?? (await today()), late_reason: o.late_reason ?? "",
    items: [{ name: "Baut uji", qty: "1", unit: "pcs", unit_price: o.total ?? 100_000, receipt_file_id: await file(s, "NOTA") }],
    acc_file_id: await file(s, "ACC_KAPTEN"), invoice_file_ids: [] as string[], recipient: { bank: "Bank Uji", name: "Nama Uji", last4: "0012", cipher: "v1.sandi" },
  };
}
export type Receipt = { id: string; code: string; total: number; is_late: boolean; version: number; review_status: string; payment_status: string };
export const submit = (p: unknown, now?: string) => as<Receipt>({ role: "service_role" }, "select public.submit_guest($1, coalesce($2::timestamptz, now()))", [JSON.stringify(p), now ?? null]);
export const direct = async (who: { sub: string }, o: Opt = {}) => {
  const p = await payload({ ...o, createdBy: who.sub });
  return as<Receipt>(who, "select public.record_transaction($1)", [JSON.stringify({
    ...p, kind: "LANGSUNG", recipient: null, acc_file_id: null, fund_source: "Kas APTRG", tracking_hash: null,
    payment: { amount: o.total ?? 100_000, paid_on: p.purchase_date, reference: `REF${randomUUID().slice(0, 8)}`, proof_file_id: await file(p.upload_session_id, "BUKTI_BAYAR"), note: "" },
  })]);
};
export const review = (who: { sub: string }, id: string, decision = "SETUJUI", reason: string | null = null, version = 1) =>
  as(who, "select public.review_transaction($1, $2, $3, $4)", [id, version, decision, reason]);
export async function pay(who: { sub: string }, id: string, amount: number, reference: string | null = `TRF${randomUUID().slice(0, 8)}`, key = randomUUID()) {
  const s = await session(who.sub);
  return as<string>(who, "select public.record_payment($1)", [JSON.stringify({ transaction_id: id, idempotency_key: key, upload_session_id: s, amount, paid_on: await today(), reference, proof_file_id: await file(s, "BUKTI_BAYAR"), note: "" })]);
}
export const claim = (who: { sub: string }, id: string) => as(who, "select public.claim_payment($1, 'MANDIRI')", [id]);
export type Summary = { cash: number; available: number; reimburse: number; direct: number; income: number; owed: number; teams: { id: string; spent: number; committed: number }[] };
export const summary = (who: { sub: string }) => as<Summary>(who, "select public.dashboard_summary()");
