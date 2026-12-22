// Unduh bukti yang masih ada di Supabase Storage ke backup/bukti, lalu cocokkan MD5. Berkas yang sudah ada dilewati.
// node --env-file=.env.local scripts/cadangkan-berkas.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
let saved = 0, skipped = 0, bad = 0;
for (let from = 0; ; from += 500) {
  const { data, error } = await db.from("files").select("id, storage_path, md5").eq("in_storage", true).eq("status", "TERLAMPIR").order("id").range(from, from + 499);
  if (error) throw new Error(error.message);
  for (const f of data) {
    const to = join("backup", "bukti", f.storage_path);
    if (existsSync(to)) { skipped++; continue; }
    const { data: blob } = await db.storage.from("bukti").download(f.storage_path);
    const body = blob && Buffer.from(await blob.arrayBuffer());
    if (!body || createHash("md5").update(body).digest("hex") !== f.md5) { console.error(`Tidak cocok: ${f.id}`); bad++; continue; }
    mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, body); saved++;
  }
  if (data.length < 500) break;
}
console.log(`${saved} disimpan, ${skipped} sudah ada, ${bad} bermasalah.`);
process.exit(bad ? 1 : 0);
