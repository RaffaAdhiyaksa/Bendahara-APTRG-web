import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { admin, auth, sehat, wib } from "./bantu";

function totp(secret: string, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))), step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(step).digest(), o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const undang = (...args: string[]) => {
  const out = execFileSync("node", ["--env-file=.env.local", "scripts/undang-akun.mjs", ...args], { encoding: "utf8" });
  return new URL(/https?:\S+/.exec(out)![0]).search;
};
test.setTimeout(45_000);
test("undangan, sandi, MFA, tindakan sensitif, dan pemulihan", async ({ browser }) => {
  const user = `uji${Date.now()}`, open = async () => (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const setPassword = async (page: Page, search: string, password: string) => {
    await page.goto(`/atur-sandi${search}`);
    await page.getByLabel("Password baru").fill(password);
    await page.getByLabel("Ulangi password").fill(password);
    await page.getByRole("button", { name: "Simpan dan masuk" }).click();
  };
  const invite = undang("--username", user, "--email", `${user}@contoh.test`, "--nama", "Akun Uji", "--peran", "B2");
  const a = await open();
  await setPassword(a, invite, "sandi-uji-pertama-1");
  await expect(a).toHaveURL(/\/bendahara$/);

  const b = await open();
  await setPassword(b, invite, "sandi-penyusup-123");
  await expect(b.getByText(/kedaluwarsa|tidak berlaku|sudah dipakai/i)).toBeVisible();

  await a.goto("/bendahara/pengaturan");
  await a.getByRole("button", { name: "Aktifkan MFA" }).click();
  const secret = (await a.locator("code").textContent())!;
  await sehat(a, "pasang MFA");
  await a.getByLabel("Kode 6 angka").fill(totp(secret));
  await a.getByRole("button", { name: "Verifikasi dan aktifkan" }).click();
  await expect(a.getByText("Tindakan sensitif di akun ini meminta kode autentikator.")).toBeVisible();

  // Sesi baru hanya dengan password: tindakan sensitif harus meminta kode.
  const c = await open();
  await c.goto("/masuk");
  await c.getByLabel("Username").fill(user);
  await c.getByLabel("Password", { exact: true }).fill("sandi-uji-pertama-1");
  await c.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(c).toHaveURL(/\/bendahara$/);
  await c.goto("/bendahara/pengaturan");
  await c.getByRole("button", { name: "Ubah", exact: true }).click();
  await c.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
  const mfa = c.getByRole("dialog", { name: "Verifikasi kode" });
  await mfa.getByLabel("Kode autentikator").fill("000000");
  await mfa.getByRole("button", { name: "Verifikasi" }).click();
  await expect(mfa.getByText(/salah|tidak cocok|kedaluwarsa/i)).toBeVisible();
  // Kode yang sama tidak bisa dipakai dua kali, jadi pakai jendela 30 detik berikutnya (masih diterima server).
  await mfa.getByLabel("Kode autentikator").fill(totp(secret, Date.now() + 30_000));
  await mfa.getByRole("button", { name: "Verifikasi" }).click();
  await expect(c.getByRole("dialog")).toHaveCount(0);

  const d = await open();
  await setPassword(d, undang("--username", user), "sandi-uji-kedua-22");
  await expect(d).toHaveURL(/\/bendahara$/);
  await admin().from("profiles").update({ active: false }).eq("username", user);
  await d.goto("/bendahara/kas");
  await expect(d).toHaveURL(/\/masuk/);
});
test("impor mutasi: pemetaan, pratinjau, duplikat, cocokkan manual, dan kas tetap", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: auth("b2"), viewport: { width: 1366, height: 768 } })).newPage();
  const n = 1_000_000 + (Date.now() % 900_000), ref = `MUT${n}`;
  await page.goto("/bendahara/kas");
  await page.getByRole("button", { name: "Catat pemasukan" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nominal").fill(String(n));
  await dlg.getByLabel("Sumber").fill(`Sumber ${ref}`);
  await dlg.getByRole("button", { name: "Simpan" }).click();
  const income = page.getByRole("listitem").filter({ hasText: `Sumber ${ref}` });
  await income.getByRole("button", { name: "Verifikasi" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Verifikasi" }).click();
  await expect(income.first().getByText("Terverifikasi")).toBeVisible();

  const csv = `Tgl;Uraian;No Ref;Debet;Kredit\n${wib(0).split("-").reverse().join("/")};SETORAN ${ref};${ref};;${n.toLocaleString("id-ID")},00\nrusak;x;;1;\n`;
  const impor = async () => {
    await page.goto("/bendahara/mutasi");
    // Diulang karena berkas bisa masuk sebelum halaman selesai aktif; orang baru bisa memilih berkas setelah tombolnya aktif.
    await expect(async () => {
      await page.getByLabel("Berkas CSV mutasi").setInputFiles({ name: `${ref}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv) });
      await expect(page.getByText("1 baris tidak ikut diimpor")).toBeVisible({ timeout: 2000 });
    }).toPass();
    await page.getByRole("button", { name: "Impor 1 mutasi" }).click();
  };
  await impor();
  await expect(page.getByText(/1 mutasi baru masuk/)).toBeVisible();
  await sehat(page, "mutasi");
  const row = page.getByRole("listitem").filter({ hasText: `SETORAN ${ref}` });
  await row.getByRole("button", { name: "Cocokkan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`Sumber ${ref}`) }).click();
  await expect(row).toHaveCount(0);
  await impor();
  await expect(page.getByText(/0 mutasi baru masuk.*1 duplikat dilewati/)).toBeVisible();
  const { data } = await admin().from("ledger_entries").select("amount").eq("amount", n);
  expect(data).toHaveLength(1);
});
