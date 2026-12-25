import "server-only";
import { md5 } from "../crypto";
import { must } from "../http";
import { serviceClient } from "../supabase";
import { type GoogleApi, GoogleError } from "./api";
import { assertPrivate, type Connection, getConnection, googleApi } from "./connection";
import { incomeRows, TABS, transactionRows, upsertRows } from "./staging";

type Job = { id: string; kind: "TRANSAKSI" | "BERKAS" | "PEMASUKAN"; entity_id: string; revision: number };
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

async function folder(api: GoogleApi, name: string, key: string, parent?: string) {
  return ((await api.findByKey(key)) ?? (await api.createFolder(name, key, parent))).id;
}

/** Buat spreadsheet dan folder staging milik aplikasi. Aman diulang. */
export async function prepareStaging(c: Connection, api: GoogleApi) {
  const db = serviceClient();
  const { data: p } = await db.from("periods").select("label").eq("active", true).single();
  const root = c.root_folder_id ?? (await folder(api, "APTRG Finance", "root"));
  const sheet = c.spreadsheet_id ?? (await api.createSpreadsheet(`APTRG Finance - Staging ${p?.label ?? ""}`, Object.entries(TABS).map(([title, header]) => ({ title, header })))).spreadsheetId;
  await must(db.from("google_connection").update({ root_folder_id: root, spreadsheet_id: sheet }).eq("id", true).select("id"));
  await assertPrivate(api, sheet);
  await assertPrivate(api, root);
}

/** Salin satu bukti ke APTRG Finance/{periode}/{jenis}/{kode}/ dan cocokkan MD5-nya. */
async function archiveFile(api: GoogleApi, root: string, fileId: string) {
  const db = serviceClient();
  const { data: f, error } = await db.from("files").select("*, transactions!files_transaction_id_fkey(code, kind, period_id)").eq("id", fileId).single();
  if (error) throw new Error("Berkas tidak terbaca");
  if (f.drive_verified_at) return;
  const t = f.transactions as { code: string; kind: string; period_id: string };
  let remote = await api.findByKey(`file:${f.id}`);
  if (!remote) {
    const { data: blob, error: e } = await db.storage.from("bukti").download(f.storage_path);
    if (e || !blob) throw new Error("Berkas sementara tidak ditemukan");
    const body = Buffer.from(await blob.arrayBuffer());
    if (md5(body) !== f.md5) throw new Error("Isi berkas sementara berubah");
    const period = await folder(api, t.period_id, `periode:${t.period_id}`, root);
    const kind = await folder(api, t.kind, `jenis:${t.period_id}:${t.kind}`, period);
    const dir = await folder(api, t.code, `kode:${t.code}`, kind);
    remote = await api.upload({ name: `${t.code}_${f.kind}_${f.id.slice(0, 8)}.${EXT[f.mime]}`, key: `file:${f.id}`, parent: dir, mime: f.mime, body });
  }
  if (remote.md5Checksum !== f.md5) throw new Error("Salinan Drive tidak sama dengan berkas asli");
  await must(db.from("files").update({ drive_file_id: remote.id, drive_verified_at: new Date().toISOString() }).eq("id", f.id).select("id"));
}

export type SyncResult = { state: "belum_terhubung" | "sibuk" | "selesai"; ok: number; failed: number };
/** Proses outbox. Google gagal hanya menunda pekerjaan; data pengajuan tidak disentuh. */
export async function runSync(limit = 15, injected?: { connection: Connection; api: GoogleApi }): Promise<SyncResult> {
  const db = serviceClient();
  const c = injected?.connection ?? (await getConnection());
  if (!c?.spreadsheet_id || !c.root_folder_id) return { state: "belum_terhubung", ok: 0, failed: 0 };
  const holder = crypto.randomUUID();
  if (!(await must(db.rpc("take_sync_lock", { p_holder: holder })))) return { state: "sibuk", ok: 0, failed: 0 };
  const out: SyncResult = { state: "selesai", ok: 0, failed: 0 };
  const stopAt = Date.now() + 45_000;
  try {
    const api = injected?.api ?? googleApi(c);
    await assertPrivate(api, c.spreadsheet_id);
    await assertPrivate(api, c.root_folder_id);
    for (let done = 0; done < limit && Date.now() < stopAt; done++) {
      const [job] = (await must(db.rpc("claim_jobs", { p_limit: 1 }))) as Job[];
      if (!job) break;
      let problem: string | null = null;
      try {
        if (job.kind === "BERKAS") await archiveFile(api, c.root_folder_id, job.entity_id);
        else await upsertRows(api, c.spreadsheet_id, job.kind === "TRANSAKSI" ? await transactionRows(job.entity_id) : await incomeRows(job.entity_id));
        out.ok++;
      } catch (e) {
        problem = e instanceof Error ? e.message : "Galat tidak dikenal";
        out.failed++;
      }
      await db.rpc("finish_job", { p_id: job.id, p_revision: job.revision, p_error: problem });
      await db.rpc("take_sync_lock", { p_holder: holder });
    }
  } finally { await db.rpc("release_sync_lock", { p_holder: holder }); }
  return out;
}
/** Dipanggil setelah respons terkirim. Kegagalan tetap tercatat di outbox. */
export async function syncQuietly() {
  try { await runSync(); } catch (e) { console.error("[sinkron]", e instanceof GoogleError ? e.message : "gagal"); }
}

/** Pembersihan harian: unggahan yatim > 24 jam, objek tanpa catatan, dan berkas sementara yang salinan Drive-nya sudah cocok > 7 hari. */
export async function cleanup(injected?: GoogleApi) {
  const db = serviceClient();
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const { data: orphans } = await db.from("files").select("id, storage_path").is("transaction_id", null).lt("created_at", ago(24)).limit(500);
  if (orphans?.length) {
    const { error } = await db.storage.from("bukti").remove(orphans.map((f) => f.storage_path));
    if (!error) await db.from("files").delete().in("id", orphans.map((f) => f.id)).is("transaction_id", null);
  }
  // Alamat unggah masih berlaku setelah berkasnya diproses atau dihapus, jadi bisa ada objek yang tidak tercatat.
  const { data: stray } = await db.rpc("stray_objects") as { data: string[] | null };
  if (stray?.length) await db.storage.from("bukti").remove(stray);
  const c = await getConnection();
  const api = injected ?? (c ? googleApi(c) : null);
  let cleared = 0;
  if (api) {
    const { data: copied } = await db.from("files").select("id, storage_path, md5, drive_file_id").eq("in_storage", true).lt("drive_verified_at", ago(24 * 7)).limit(100);
    for (const f of copied ?? []) {
      const m = await api.metadata(f.drive_file_id!).catch(() => null);
      if (!m || m.trashed || m.md5Checksum !== f.md5) continue;
      const { error } = await db.from("files").update({ in_storage: false }).eq("id", f.id);
      if (!error) { await db.storage.from("bukti").remove([f.storage_path]); cleared++; }
    }
  }
  await db.from("upload_sessions").delete().lt("expires_at", ago(24));
  await db.from("rate_limits").delete().lt("window_start", ago(48));
  await db.from("settings").update({ cleaned_at: new Date().toISOString() }).eq("id", true);
  return { orphans: orphans?.length ?? 0, stray: stray?.length ?? 0, cleared };
}
