import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { admin, auth, isiPembelian, maju, photo, sehat, staffPage, unggah, wib } from "./bantu";

// Satu tes untuk tiap bug yang pernah ditemukan saat audit, supaya tidak muncul lagi.
const langkah2 = async (page: import("@playwright/test").Page, nama: string) => {
  await page.goto("/");
  await isiPembelian(page, { nama, kebutuhan: "Uji regresi", tim: ["UMUM"], tanggal: wib(0) });
  await maju(page, "Lanjut");
};
const rekening = async (page: import("@playwright/test").Page) => {
  await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh"); await page.getByLabel("Nomor rekening").fill("0077001122"); await page.getByLabel("Nama pemilik rekening").fill("Uji Fiktif");
  await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();
};
const tiga = () => Promise.all([1, 2, 3].map((n) => photo(`nota-${n}.jpg`)));

test("tiga foto nota, satu dipilih barang: semuanya tersimpan", async ({ page }) => {
  const nama = `Bukti A ${Date.now()}`;
  await langkah2(page, nama);
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles(await tiga());
  await expect(page.getByText("Terunggah")).toHaveCount(3);
  await page.getByLabel("Nama barang").fill("Kabel"); await page.getByLabel("Harga satuan").fill("15000");
  await page.getByLabel("Nota untuk barang ini").selectOption({ index: 1 });
  await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await maju(page, "Lanjut"); await rekening(page);
  await maju(page, "Periksa dan kirim"); await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click();
  await expect(page.getByTestId("kode")).toBeVisible();
  const { data } = await admin().from("transactions").select("files!files_transaction_id_fkey(kind)").eq("buyer_name", nama).single();
  expect(data!.files.filter((f) => f.kind === "NOTA")).toHaveLength(3);
});
test("batal mengganti lalu ambil foto: foto lama tetap ada", async ({ page }) => {
  await langkah2(page, "Bukti B");
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles(await tiga());
  await expect(page.getByText("Terunggah")).toHaveCount(3);
  const c = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Ganti nota-1.jpg" }).click(); await c;
  await page.getByLabel("Kamera Nota pembelian").setInputFiles(await photo("kamera.jpg"));
  await expect(page.getByText("Terunggah")).toHaveCount(4);
});
test("mengganti foto: barang tetap terhubung", async ({ page }) => {
  await langkah2(page, "Bukti C");
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles(await tiga());
  await expect(page.getByText("Terunggah")).toHaveCount(3);
  await page.getByLabel("Nota untuk barang ini").selectOption({ index: 1 });
  const [c] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Ganti nota-1.jpg" }).click()]);
  await c.setFiles(await photo("ganti.jpg"));
  await expect(page.getByText("Terunggah")).toHaveCount(3);
  await expect(page.getByLabel("Nota untuk barang ini")).not.toHaveValue("");
});
test("invoice yang gagal menahan langkah berikutnya", async ({ page }) => {
  await langkah2(page, "Bukti D");
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg")); await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await page.getByLabel("Nama barang").fill("Kabel"); await page.getByLabel("Harga satuan").fill("15000");
  await page.getByLabel("Berkas Invoice tambahan (opsional)", { exact: true }).setInputFiles({ name: "foto.heic", mimeType: "image/heic", buffer: Buffer.from("bukan foto") });
  await expect(page.getByText("Foto ini tidak bisa dibuka di perangkatmu.")).toBeVisible();
  await maju(page, "Lanjut");
  await expect(page.getByRole("heading", { name: "Barang dan bukti", level: 2 })).toBeVisible();
  await expect(page.getByText(/Ada berkas yang gagal terunggah/)).toBeInViewport();
});
test("tombol Kembali HP mundur satu langkah, foto selamat saat halaman dimuat ulang", async ({ page }) => {
  await page.goto("/status"); await page.getByRole("link", { name: /APTRG Finance/ }).click();
  await expect(page.getByRole("heading", { name: "Ajukan Pembelian" })).toBeVisible();
  await isiPembelian(page, { nama: "Bukti E", kebutuhan: "Uji regresi", tim: ["UMUM"], tanggal: wib(0) }); await maju(page, "Lanjut");
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg"));
  await page.goBack();
  await expect(page.getByLabel("Nama pembeli")).toHaveValue("Bukti E");
  await page.goForward();
  await expect(page.getByText("Terunggah")).toHaveCount(1);
  await page.reload();
  await expect(page.getByText("Terunggah")).toHaveCount(1);
});
test("isian selamat walau halaman dimuat ulang saat foto masih diunggah", async ({ page }) => {
  await page.route("**/storage/v1/object/upload/**", () => { /* unggahan digantung */ });
  await langkah2(page, "Bukti L");
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles(await photo("nota.jpg"));
  await page.getByLabel("Nama barang").fill("Kabel panjang");
  await page.reload();
  await expect(page.getByLabel("Nama barang")).toHaveValue("Kabel panjang");
});
test("galat berkas terlihat di layar HP", async ({ page }) => {
  await langkah2(page, "Bukti F");
  await page.getByLabel("Nama barang").fill("Kabel"); await page.getByLabel("Harga satuan").fill("15000");
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg"));
  await page.evaluate(() => window.scrollTo({ top: 0 }));
  await maju(page, "Lanjut");
  await expect(page.getByText("Unggah screenshot chat ACC kapten.")).toBeInViewport();
});
test("tim nonaktif di draf tidak mengunci pengajuan", async ({ page }) => {
  await admin().from("teams").upsert({ id: "uji-nonaktif", name: "Uji nonaktif", position: 99, active: false });
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("aptrg-draf-pengajuan", JSON.stringify({ kind: "REIMBURSE", team_ids: ["uji-nonaktif"] })));
  await page.reload(); await expect(page.getByLabel("Nama pembeli")).toBeVisible();
  await maju(page, "Lanjut");
  await expect(page.getByText("Pilih minimal satu tim.")).toBeVisible();
});
test("login dengan isian otomatis browser", async ({ browser }) => {
  const { PASSWORD } = await import("./bantu"), page = await (await browser.newContext()).newPage();
  await page.goto("/masuk"); await page.waitForLoadState("networkidle");
  await page.evaluate((p) => { (document.getElementById("username") as HTMLInputElement).value = "b2.demo"; (document.getElementById("password") as HTMLInputElement).value = p; }, PASSWORD);
  await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeEnabled({ timeout: 2000 });
});
test("mengetik sebelum halaman siap tidak hilang dan tidak masuk alamat", async ({ page }) => {
  await page.route("**/_next/static/**/*.js", async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); });
  await page.goto("/", { waitUntil: "commit" });
  await page.getByLabel("Nama pembeli").pressSequentially("Budi Uji", { delay: 20 });
  await page.getByRole("radio", { name: /Bendahara \(pembayaran langsung\)/ }).check();
  await page.getByRole("checkbox", { name: "FW", exact: true }).check();
  await page.getByLabel("Nama pembeli").press("Enter");
  await expect(page.getByRole("button", { name: "Lanjut" }).filter({ visible: true })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByLabel("Nama pembeli")).toHaveValue("Budi Uji");
  await expect(page.getByRole("checkbox", { name: "FW", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Bendahara \(pembayaran langsung\)/ })).toBeChecked();
  expect(page.url()).not.toContain("buyer_name");
});
test("Berikutnya mengikuti antrean, tidak bolak-balik", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: auth("b2"), viewport: { width: 1366, height: 768 } })).newPage();
  await page.goto("/bendahara/pengajuan?tab=tinjau"); await page.getByRole("row").nth(1).getByRole("link").click();
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) { const h = page.getByRole("heading", { level: 1 }); await expect(h).toHaveText(/^(RB|PL)-/); seen.push((await h.textContent())!); const n = page.getByRole("link", { name: /^Berikutnya: / }), kode = /(RB|PL)-\d+-\d+/.exec((await n.textContent())!)![0]; await n.click(); await expect(h).toHaveText(kode); }
  expect(new Set(seen).size).toBe(3);
});
test("sesi unggah habis: foto diunggah ulang sendiri", async ({ page, context }) => {
  await langkah2(page, `Bukti K ${Date.now()}`);
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg")); await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await page.getByLabel("Nama barang").fill("Kabel"); await page.getByLabel("Harga satuan").fill("15000"); await maju(page, "Lanjut"); await rekening(page);
  await context.clearCookies({ name: "apf_unggah" });
  const kirim = async () => { await maju(page, "Periksa dan kirim"); await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click(); };
  await kirim(); await expect(page.getByText(/diunggah ulang|Unggah ulang/)).toBeVisible();
  await kirim();
  await expect(page.getByTestId("kode")).toBeVisible();
});

test("isian diubah setelah jawaban server hilang: yang tersimpan diberitahukan, bukan dianggap berubah", async ({ page }) => {
  const nama = `Uji tersimpan ${Date.now()}`;
  await langkah2(page, nama);
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg")); await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await page.getByLabel("Nama barang").fill("Kabel"); await page.getByLabel("Harga satuan").fill("15000"); await maju(page, "Lanjut"); await rekening(page);
  await page.route("**/api/pengajuan", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
  const kirim = async () => { await maju(page, "Periksa dan kirim"); await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click(); };
  await kirim(); await expect(page.getByText(/tidak akan membuat pengajuan ganda/)).toBeVisible();
  await page.getByLabel("Nama pemilik rekening").fill("Uji Lain");
  await kirim();
  await expect(page.getByTestId("kode")).toBeVisible();
  await expect(page.getByText(/sudah tersimpan/i).first()).toBeVisible();
  const { data } = await admin().from("transactions").select("recipient_name").eq("buyer_name", nama);
  expect(data).toEqual([{ recipient_name: "Uji Fiktif" }]);
});
test("kode di alamat membuka detail, dan foto bukti dibuka di tempat bersama barangnya", async ({ browser, page }) => {
  const b2 = await staffPage(browser, "b2", page);
  await b2.goto("/bendahara/transaksi/RB-2627-0001");
  await expect(b2).toHaveURL(/transaksi\/[0-9a-f-]{36}$/);
  await expect(b2.getByRole("heading", { name: "RB-2627-0001" })).toBeVisible();
  await b2.getByRole("button", { name: "Lihat Nota 1" }).click();
  const d = b2.getByRole("dialog");
  await expect(d.getByRole("heading", { name: /^Nota 1/ })).toBeVisible();
  await expect(d.getByRole("heading", { name: "Barang di nota ini" })).toBeVisible();
  await expect.poll(() => d.getByRole("img", { name: "Nota 1" }).evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // Foto utuh harus muat di layar sebelum diperbesar.
  expect(await d.getByRole("img", { name: "Nota 1" }).evaluate((i) => { const a = i.getBoundingClientRect(), b = i.parentElement!.getBoundingClientRect(); return a.bottom <= b.bottom + 1 && a.right <= b.right + 1; })).toBe(true);
  await sehat(b2, "foto bukti");
  await d.getByRole("button", { name: "Perbesar foto" }).click();
  await expect(d.getByRole("button", { name: "Kecilkan foto" })).toBeVisible();
  await b2.keyboard.press("ArrowRight");
  await expect(d.getByRole("heading", { name: /^Nota 1/ })).toHaveCount(0);
  await b2.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await b2.goto("/bendahara/transaksi/RB-2627-99999");
  await expect(b2.getByText("Halaman tidak ditemukan")).toBeVisible();
});
test("anggaran sekali isi, pemasukan langsung terverifikasi, dan laporan kas cocok dengan saldo", async ({ browser, page }) => {
  const b2 = await staffPage(browser, "b2", page), dlg = b2.getByRole("dialog"), n = 2_000_000 + (Date.now() % 900_000), sumber = `Iuran ${n}`;
  await b2.goto("/bendahara/kas");
  await b2.getByRole("button", { name: "Isi semua" }).click();
  await dlg.getByLabel("MAGANG").fill(String(n));
  await dlg.getByLabel("Alasan").fill("Hasil rapat uji");
  await sehat(b2, "anggaran semua tim");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(b2.getByRole("listitem").filter({ hasText: "MAGANG" }).first()).toContainText(n.toLocaleString("id-ID"));
  await b2.getByRole("button", { name: "Catat pemasukan" }).click();
  await dlg.getByLabel("Nominal").fill(String(n)); await dlg.getByLabel("Sumber").fill(sumber);
  await dlg.getByLabel("Uangnya sudah terlihat di rekening").check();
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(b2.getByRole("listitem").filter({ hasText: sumber }).first().getByText("Terverifikasi")).toBeVisible();
  const r = await b2.request.get("/api/bendahara/ekspor?format=kas");
  expect(r.ok()).toBe(true);
  const isi = Object.entries(unzipSync(await r.body())).map(([, v]) => strFromU8(v)).join("\n");
  for (const t of ["Ringkasan", "Buku kas", "Pemasukan", "Anggaran", sumber]) expect(isi).toContain(t);
});
test("sesi bendahara habis: isian dialog tetap ada dan ada jalan masuk lagi", async ({ browser }) => {
  const { PASSWORD } = await import("./bantu"), c = await browser.newContext(), page = await c.newPage();
  await page.goto("/masuk"); await page.getByLabel("Username").fill("b2.demo"); await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click(); await expect(page).toHaveURL(/\/bendahara$/);
  await page.goto("/bendahara/kas"); await page.getByRole("button", { name: "Catat pemasukan" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nominal").fill("1000"); await dlg.getByLabel("Sumber").fill("Uji sesi habis");
  await c.clearCookies();
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg.getByRole("link", { name: "Masuk lagi di tab baru" })).toBeVisible();
  await expect(dlg.getByLabel("Sumber")).toHaveValue("Uji sesi habis");
});
test("tim baru tidak menimpa tim lama, dan Riwayat bisa disaring dari status tinjau", async ({ browser }) => {
  const page = await (await browser.newContext({ storageState: auth("b2"), viewport: { width: 1366, height: 768 } })).newPage(), nama = `Umum ${Date.now()}`;
  await page.goto("/bendahara/pengaturan");
  await page.getByRole("button", { name: "Tambah tim" }).click();
  await page.getByRole("dialog").getByLabel("Nama tim").fill(nama);
  await page.getByRole("dialog").getByLabel("Aktif").uncheck();
  await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: nama })).toBeVisible();
  expect((await admin().from("teams").select("name").eq("id", "umum").single()).data!.name).toBe("UMUM");
  await page.goto("/bendahara/riwayat?review=DISETUJUI");
  await expect(page.getByText(/sudah dibayar/)).toBeVisible();
  await expect(page.getByRole("table").getByText("Menunggu ditinjau")).toHaveCount(0);
});
test("Beranda mengingatkan unduhan mingguan sampai Excel lengkap diunduh", async ({ browser, page }) => {
  const b2 = await staffPage(browser, "b2", page), hint = b2.getByText("Waktunya unduh cadangan");
  await b2.request.get("/api/bendahara/ekspor?format=xlsx&q=RB-2627-0001");
  await b2.goto("/bendahara");
  await expect(b2.getByRole("heading", { level: 1, name: "Beranda" })).toBeVisible();
  const { count } = await admin().from("audit_log").select("id", { count: "exact", head: true }).eq("action", "EKSPOR_XLSX").eq("detail->>semua", "true");
  if (!count) { const { data } = await admin().from("transactions").select("first_submitted_at").order("first_submitted_at").limit(1).single(); if (Date.now() - Date.parse(data!.first_submitted_at) > 8 * 864e5) await expect(hint).toBeVisible(); }
  await b2.request.get("/api/bendahara/ekspor?format=xlsx");
  await b2.reload();
  await expect(b2.getByRole("heading", { level: 1, name: "Beranda" })).toBeVisible();
  await expect(hint).toHaveCount(0);
});
