import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

process.loadEnvFile(".env.local");
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.SUPABASE_URL!).hostname)) throw new Error("E2E hanya untuk Supabase lokal.");
export const PASSWORD = /PASSWORD = "(.+?)"/.exec(readFileSync("scripts/seed-lokal.mjs", "utf8"))![1]!;
export const admin = () => createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
export const auth = (who: "b1" | "b2" | "lihat") => `test-results/.auth/${who}.json`;
export const wib = (daysAgo = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() - daysAgo * 864e5));
export const photo = async (name: string, side = 900) => ({ name, mimeType: "image/jpeg", buffer: await sharp({ create: { width: side, height: side, channels: 3, background: "#ddd", noise: { type: "gaussian", mean: 150, sigma: 25 } } }).jpeg({ quality: 80 }).toBuffer() });
export const staffPage = async (browser: Browser, who: "b1" | "b2" | "lihat", page: Page) => {
  const c = await browser.newContext({ storageState: auth(who), viewport: page.viewportSize() });
  return c.newPage();
};

/** Tidak ada geser mendatar, dan tidak ada pelanggaran aksesibilitas otomatis tingkat WCAG A/AA. */
export async function sehat(page: Page, where: string) {
  await page.waitForTimeout(350); // Animasi masuk 200 ms harus selesai supaya kontras terbaca benar.
  const { inner, scroll } = await page.evaluate(() => ({ inner: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(scroll, `geser mendatar di ${where}`).toBeLessThanOrEqual(inner);
  // Header dan bilah bawah yang melayang selalu menutupi sebagian halaman di satu posisi gulir. Pindai sebagai elemen biasa.
  const style = await page.addStyleTag({ content: ".fixed,.sticky{position:static!important}" });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  await style.evaluate((e) => (e as Element).remove());
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`), `aksesibilitas di ${where}`).toEqual([]);
}
export const maju = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }).click();
export async function unggah(page: Page, label: string, file: Awaited<ReturnType<typeof photo>>) {
  await page.getByLabel(label, { exact: true }).setInputFiles(file);
  await expect(page.getByRole("listitem").filter({ hasText: file.name }).getByText("Terunggah")).toBeVisible();
}
export async function isiPembelian(page: Page, d: { nama: string; kebutuhan: string; tim: string[]; tanggal: string }) {
  await page.getByLabel("Nama pembeli").fill(d.nama);
  await page.getByLabel(/^Nomor WhatsApp/).fill("0812 0000 0000");
  await page.getByLabel("Kebutuhan").fill(d.kebutuhan);
  for (const t of d.tim) await page.getByRole("checkbox", { name: t, exact: true }).check();
  await page.getByLabel("Tanggal pembelian").fill(d.tanggal);
}
/** Di bawah 1024 px daftarnya ringkas dan harus dibuka dulu. */
export async function bukaTransaksi(page: Page, teks: string | RegExp) {
  if (page.viewportSize()!.width >= 1024) return page.getByRole("row").filter({ hasText: teks }).getByRole("link").click();
  const row = page.getByRole("listitem").filter({ hasText: teks });
  await row.locator("summary").click();
  await row.getByRole("link", { name: "Buka detail" }).click();
}
