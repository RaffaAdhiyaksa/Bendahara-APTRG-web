// Buat undangan akun, atau tautan pemulihan bila username sudah ada.
// npm run akun:undang -- --username nama --email a@b.c --nama "Nama Lengkap" --peran B1
// Peran: B1, B2, atau LIHAT (hanya melihat).
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

const { values: a } = parseArgs({ options: { username: { type: "string" }, email: { type: "string" }, nama: { type: "string" }, peran: { type: "string" } } });
const stop = (m) => { console.error(m); process.exit(1); };
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_URL } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !APP_URL) stop("Isi .env.local dulu.");
if (!a.username) stop("--username wajib diisi.");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const username = a.username.toLowerCase();
const { data: old } = await db.from("profiles").select("user_id").eq("username", username).maybeSingle();
let link;
if (old) {
  const { data: u } = await db.auth.admin.getUserById(old.user_id);
  link = await db.auth.admin.generateLink({ type: "recovery", email: u.user.email });
} else {
  if (!a.email || !a.nama || !["B1", "B2", "LIHAT"].includes(a.peran)) stop("Akun baru butuh --email, --nama, dan --peran B1, B2, atau LIHAT.");
  link = await db.auth.admin.generateLink({ type: "invite", email: a.email });
  if (link.error) stop(`Gagal: ${link.error.message}`);
  const { error } = await db.from("profiles").insert({ user_id: link.data.user.id, username, display_name: a.nama, role: a.peran });
  if (error) { await db.auth.admin.deleteUser(link.data.user.id); stop(`Gagal membuat profil: ${error.message}`); }
}
if (link.error) stop(`Gagal: ${link.error.message}`);
const { hashed_token, verification_type } = link.data.properties;
console.log(`Kirim tautan sekali pakai ini langsung ke pemilik akun ${username}:\n${new URL(`/atur-sandi?${new URLSearchParams({ token_hash: hashed_token, type: verification_type })}`, APP_URL)}`);
