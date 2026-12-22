import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GoogleApi } from "@/server/google/api";
import type { Connection } from "@/server/google/connection";
import { differences, TABS } from "@/server/google/staging";
import { runSync } from "@/server/google/sync";
import { serviceClient } from "@/server/supabase";
import { FakeGoogle } from "./google-tiruan";

// Memakai data dari `npm run seed:lokal`. Status antrean dan arsip dikembalikan setelah selesai.
const g = new FakeGoogle();
const api = new GoogleApi(async () => "token", g.fetch);
const connection: Connection = { refresh_cipher: "", scopes: "", account_email: "uji@contoh.test", spreadsheet_id: "sheet", root_folder_id: "akar", connected_at: "" };
const sync = (n = 500) => runSync(n, { connection, api });
const reset = async () => {
  const db = serviceClient();
  await db.from("files").update({ drive_file_id: null, drive_verified_at: null }).not("drive_file_id", "is", null);
  await db.from("outbox").update({ status: "MENUNGGU", attempts: 0, last_error: null, synced_at: null, next_attempt_at: new Date().toISOString() }).neq("status", "x");
  await db.rpc("release_sync_lock", { p_holder: crypto.randomUUID() });
};
beforeAll(async () => {
  for (const [t, h] of Object.entries(TABS)) g.tabs.set(t, [h]);
  g.files.set("akar", { id: "akar", name: "APTRG Finance", key: "root", parents: [] });
  await reset();
});
afterAll(reset);
const jobs = async (status: string) => (await serviceClient().from("outbox").select("id", { count: "exact", head: true }).eq("status", status)).count!;

describe("sinkronisasi staging", () => {
  it("Google mati: pekerjaan ditunda, pengajuan utuh, tidak ada yang ditulis", async () => {
    const before = (await serviceClient().from("transactions").select("id", { count: "exact", head: true })).count;
    g.down = true;
    await expect(sync()).rejects.toThrow(/Google/);
    g.down = false;
    expect(await jobs("SELESAI")).toBe(0);
    expect((await serviceClient().from("transactions").select("id", { count: "exact", head: true })).count).toBe(before);
  });
  it("menolak menulis ke tujuan yang dibagikan lewat link", async () => {
    g.sharing = "anyone";
    await expect(sync()).rejects.toThrow("tidak privat");
    g.sharing = "user";
    expect(g.tabs.get("Pengajuan")).toHaveLength(1);
  });
  it("salinan Drive yang rusak tidak dianggap selesai", async () => {
    g.corrupt = true;
    const r = await sync();
    g.corrupt = false;
    expect(r.failed).toBeGreaterThan(0);
    expect((await serviceClient().from("files").select("id").not("drive_verified_at", "is", null)).data).toEqual([]);
    for (const [k, f] of g.files) if (f.body) g.files.delete(k);
  });
  it("menulis semua data sekali, meski respons tulis sempat hilang dan sinkronisasi diulang", async () => {
    await reset();
    g.loseNextAppend = true;
    for (let i = 0; i < 6; i++) { await sync(); await serviceClient().from("outbox").update({ next_attempt_at: new Date().toISOString() }).eq("status", "MENUNGGU"); }
    expect(await jobs("SELESAI")).toBeGreaterThan(0);
    expect(await jobs("MENUNGGU")).toBe(0);
    const { count } = await serviceClient().from("transactions").select("id", { count: "exact", head: true });
    expect(g.tabs.get("Pengajuan")).toHaveLength(count! + 1);
    for (const [tab, rows] of g.tabs) expect(new Set(rows.map((r) => r[0])).size, tab).toBe(rows.length);
    expect(await differences(api, "sheet")).toEqual([]);
    await serviceClient().from("outbox").update({ status: "MENUNGGU" }).neq("status", "x");
    await sync();
    expect(g.tabs.get("Pengajuan")).toHaveLength(count! + 1);
  });
  it("angka tetap angka, rekening tersamar, dan bukti masuk folder yang benar", () => {
    const [, ...rows] = g.tabs.get("Pengajuan")!, at = (h: string) => TABS.Pengajuan!.indexOf(h);
    for (const r of rows) { expect(typeof r[at("total")]).toBe("number"); expect(String(r[at("rekening_tersamar")])).toMatch(/^(••••\d{1,4})?$/); }
    const proof = [...g.files.values()].find((f) => f.body)!;
    expect(g.path(proof)).toMatch(/^APTRG Finance\/2026-2027\/(REIMBURSE|LANGSUNG)\/(RB|PL)-2627-\d{4}\/(RB|PL)-2627-\d{4}_[A-Z_]+_[0-9a-f]{8}\.\w+$/);
  });
  it("laporan selisih menemukan angka yang diubah orang", async () => {
    g.tabs.get("Pengajuan")![1]![TABS.Pengajuan!.indexOf("total")] = 1;
    expect(await differences(api, "sheet")).toHaveLength(1);
  });
});
