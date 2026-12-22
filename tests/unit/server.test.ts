import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, trackingHash, trackingToken } from "@/server/crypto";
import { GoogleApi } from "@/server/google/api";
import { assertPrivate } from "@/server/google/connection";
import { FORM_B1_HEADER, readFormB1, serialToDate } from "@/server/google/masteran";
import { mutation } from "@/server/http";
import { PayoutFlow, PayoutSimulator } from "@/server/payout";
import { sniff } from "@/server/uploads";

describe("kripto", () => {
  it("rekening terenkripsi, terikat konteks, dan menolak perubahan", () => {
    const c = encrypt("0012345678", "rekening");
    expect(c).not.toContain("0012345678");
    expect(encrypt("0012345678", "rekening")).not.toBe(c);
    expect(decrypt(c, "rekening")).toBe("0012345678");
    expect(() => decrypt(c, "lain")).toThrow();
    expect(() => decrypt(c.slice(0, -2) + "AA", "rekening")).toThrow();
  });
  it("retry mendapat token yang sama, pengajuan lain mendapat token berbeda", () => {
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(trackingToken(a)).toBe(trackingToken(a));
    expect(trackingToken(a)).toMatch(/^[0-9A-Z]{32}$/);
    expect(trackingToken(a)).not.toBe(trackingToken(b));
    expect(trackingHash(trackingToken(a))).not.toContain(trackingToken(a));
  });
});
it("mengenali format dari isi berkas", async () => {
  const img = sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } });
  expect(sniff(await img.clone().jpeg().toBuffer())).toBe("image/jpeg");
  expect(sniff(await img.clone().png().toBuffer())).toBe("image/png");
  expect(sniff(await img.clone().webp().toBuffer())).toBe("image/webp");
  expect(sniff(Buffer.from("%PDF-1.7 isi %%EOF"))).toBe("application/pdf");
  expect(sniff(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
});
describe("penjaga permintaan", () => {
  const call = (headers: Record<string, string>, body = "{}") => mutation(async () => ({ ok: 1 }))(new Request("http://localhost:3000/api/x", { method: "POST", headers: { host: "localhost:3000", ...headers }, body }), { params: Promise.resolve({}) });
  it("menolak asal lain, tanpa asal, dan bukan JSON", async () => {
    const json = { "content-type": "application/json" };
    expect((await call({ ...json, origin: "https://jahat.test" })).status).toBe(403);
    expect((await call(json)).status).toBe(403);
    expect((await call({ origin: "http://localhost:3000", "content-type": "text/plain" })).status).toBe(415);
    expect((await call({ ...json, origin: "http://localhost:3000" }, "{rusak")).status).toBe(400);
    expect((await call({ ...json, origin: "http://localhost:3000" })).status).toBe(200);
  });
});
describe("Google", () => {
  const api = (reply: unknown) => new GoogleApi(async () => "token", (async () => Response.json(reply)) as typeof fetch);
  it("menolak tujuan yang dibagikan lewat link", async () => {
    await expect(assertPrivate(api({ permissions: [{ type: "user", role: "owner" }, { type: "anyone", role: "reader" }] }), "x")).rejects.toThrow("tidak privat");
    await assertPrivate(api({ permissions: [{ type: "user", role: "owner" }] }), "x");
  });
  it("membaca Form_Bendahara1 dan berhenti bila headernya berubah", async () => {
    const proof = "https://drive.google.com/open?id=uji";
    const { rows, skipped } = await readFormB1(api({ values: [FORM_B1_HEADER, [46378.5, "rb-2627-0001 ", "Uji", 27_000, 46378, proof, ""], [46378.6, "RB-2627-0002", "Uji", "27 ribu", 46378, proof], []] }), "x");
    expect(rows).toEqual([expect.objectContaining({ code: "RB-2627-0001", amount: 27_000, paid_on: "2026-12-22" })]);
    expect(skipped).toBe(1);
    expect(serialToDate(46378)).toBe("2026-12-22");
    await expect(readFormB1(api({ values: [["Kode", "lain"]] }), "x")).rejects.toThrow("Header");
  });
});
describe("simulator payout", () => {
  it("butuh dua pemeriksa, tidak lunas hanya karena diterima API, dan membuang event ganda", async () => {
    const sim = new PayoutSimulator("rahasia-uji"), f = new PayoutFlow(sim);
    f.request("k1", 1000, "a");
    expect(() => f.approve("k1", "a")).toThrow();
    f.approve("k1", "b");
    expect(() => f.approve("k1", "b")).toThrow();
    await expect(f.execute("k1")).rejects.toThrow();
    f.approve("k1", "c");
    await f.execute("k1");
    expect(f.get("k1")!.state).toBe("DIKIRIM");
    const raw = JSON.stringify(sim.results.get("k1"));
    expect(f.webhook(raw, "00")).toBe(false);
    expect([f.webhook(raw, sim.sign(raw)), f.webhook(raw, sim.sign(raw))]).toEqual([true, false]);
    expect(f.get("k1")!.state).toBe("BERHASIL");
  });
  it("timeout masuk rekonsiliasi tanpa kirim ulang", async () => {
    const sim = new PayoutSimulator("rahasia-uji", "timeout"), f = new PayoutFlow(sim);
    f.request("k2", 1000, "a"); f.approve("k2", "b"); f.approve("k2", "c");
    await f.execute("k2");
    expect(f.get("k2")!.state).toBe("PERLU_REKONSILIASI");
    await expect(f.execute("k2")).rejects.toThrow();
    await f.reconcile("k2");
    expect(sim.sent).toEqual(["k2"]);
    expect(f.get("k2")!.state).toBe("BERHASIL");
  });
});
