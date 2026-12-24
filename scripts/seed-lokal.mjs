// Data FIKTIF untuk Supabase lokal. Menolak berjalan di alamat lain. Aman dijalankan ulang.
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const { SUPABASE_URL = "", SUPABASE_ANON_KEY = "", SUPABASE_SERVICE_ROLE_KEY = "" } = process.env;
if (!["127.0.0.1", "localhost"].includes(new URL(SUPABASE_URL).hostname)) { console.error("Seed hanya untuk Supabase lokal."); process.exit(1); }
const opt = { auth: { persistSession: false } };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opt);
export const PASSWORD = "UjiLokal-2627-aptrg"; // Hanya berlaku di database lokal.
const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

async function staff(username, name, role) {
  const { data: p } = await admin.from("profiles").select("user_id").eq("username", username).maybeSingle();
  if (!p) {
    const { user } = ok(await admin.auth.admin.createUser({ email: `${username}@contoh.test`, password: PASSWORD, email_confirm: true }));
    ok(await admin.from("profiles").insert({ user_id: user.id, username, display_name: name, role }).select());
  }
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opt);
  const { user } = ok(await db.auth.signInWithPassword({ email: `${username}@contoh.test`, password: PASSWORD }));
  return { db, id: user.id };
}
const b1 = await staff("b1.demo", "Bendahara Satu (demo)", "B1");
const b2 = await staff("b2.demo", "Bendahara Dua (demo)", "B2");
await staff("lihat.demo", "Pengamat (demo)", "LIHAT");
console.log("Akun lokal siap: b1.demo, b2.demo, dan lihat.demo. Password ada di scripts/seed-lokal.mjs.");
if ((await admin.from("transactions").select("id").eq("buyer_name", "Contoh Satu").limit(1)).data?.length) { console.log("Data contoh sudah ada."); process.exit(0); }

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
const ago = (n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);
const session = async (by) => ok(await admin.from("upload_sessions").insert({ token_hash: randomUUID(), created_by: by, expires_at: new Date(Date.now() + 36e5).toISOString() }).select("id").single()).id;
async function file(s, kind, text) {
  const body = await sharp({ text: { text: `<b>CONTOH FIKTIF</b>\n${text}`, width: 600, height: 800, rgba: false } }).extend({ top: 60, bottom: 60, left: 60, right: 60 }).negate().jpeg().toBuffer();
  const id = randomUUID(), path = `${s}/${id}`;
  ok(await admin.storage.from("bukti").upload(path, body, { contentType: "image/jpeg" }));
  ok(await admin.from("files").insert({ id, upload_session_id: s, kind, status: "TERVERIFIKASI", storage_path: path, original_name: `${kind.toLowerCase()}.jpg`, mime: "image/jpeg", size_bytes: body.length, md5: createHash("md5").update(body).digest("hex"), sha256: createHash("sha256").update(body).digest("hex") }).select());
  return id;
}
async function base(by, { buyer, purpose, teams, date, items, late = "" }) {
  const s = await session(by), nota = await file(s, "NOTA", `Nota ${purpose}`);
  return { s, p: { idempotency_key: randomUUID(), payload_hash: "seed", tracking_hash: randomUUID(), upload_session_id: s, buyer_name: buyer, contact_wa: "6281200000000", purpose, team_ids: teams, purchase_date: date, late_reason: late, duplicate_note: "",
    items: items.map(([name, qty, unit, unit_price]) => ({ name, qty, unit, unit_price, receipt_file_id: nota })), invoice_file_ids: [] } };
}
async function guest(o, kind = "REIMBURSE") {
  const { s, p } = await base(null, o);
  return ok(await admin.rpc("submit_guest", { p: { ...p, kind, acc_file_id: await file(s, "ACC_KAPTEN", "ACC kapten"), recipient: { bank: "Bank Contoh", name: o.buyer, last4: "0012", cipher: "v1.seed.tidak.valid" } } }));
}
ok(await b2.db.rpc("set_opening_balance", { p_amount: 5_000_000, p_reason: "Contoh saldo awal fiktif" }));
const income = randomUUID();
ok(await b2.db.rpc("record_income", { p: { id: income, amount: 2_000_000, received_on: ago(6), source: "Dana kegiatan contoh", reference: "CONTOH-IN-01", note: "" } }));
ok(await b2.db.rpc("decide_income", { p_id: income, p_decision: "VERIFIKASI" }));
for (const [t, n] of [["fw", 1_500_000], ["rp", 1_200_000], ["vtol", 1_000_000], ["lela", 900_000]]) ok(await b2.db.rpc("set_budget", { p_team: t, p_amount: n, p_reason: "Contoh anggaran fiktif" }));
await guest({ buyer: "Contoh Satu", purpose: "Suku cadang sayap", teams: ["fw", "rp", "vtol"], date: ago(1), items: [["Baut M3x30", "50", "pcs", 1000], ["Kabel AWG 22", "2.5", "meter", 20_000]] });
await guest({ buyer: "Contoh Dua", purpose: "Konsumsi uji terbang", teams: ["umum"], date: ago(9), items: [["Air mineral", "2", "dus", 45_000]], late: "Nota baru diterima dari toko" });
await guest({ buyer: "Contoh Lima", purpose: "Sewa lapangan uji", teams: ["fw"], date: ago(1), items: [["Sewa lapangan", "1", "hari", 150_000]] }, "LANGSUNG");
const r = await guest({ buyer: "Contoh Tiga", purpose: "Baterai telemetri", teams: ["lela"], date: ago(2), items: [["Baterai LiPo contoh", "1", "pcs", 325_000]] });
ok(await b2.db.rpc("review_transaction", { p_id: r.id, p_version: 1, p_decision: "SETUJUI", p_reason: null }));
const { s, p } = await base(b1.id, { buyer: "Contoh Empat", purpose: "Alat tulis", teams: ["umum"], date: ago(3), items: [["Spidol", "4", "pcs", 9_000]] });
ok(await b1.db.rpc("record_transaction", { p: { ...p, kind: "LANGSUNG", tracking_hash: null, recipient: null, acc_file_id: null, fund_source: "Kas APTRG", payment: { amount: 36_000, paid_on: ago(3), reference: "CONTOH-PL-01", proof_file_id: await file(s, "BUKTI_BAYAR", "Bukti bayar"), note: "" } } }));
console.log("Data contoh fiktif dibuat.");
