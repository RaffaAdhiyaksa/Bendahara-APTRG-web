import { expect, test } from "@playwright/test";
import { bukaTransaksi, isiPembelian, maju, photo, sehat, staffPage, unggah, wib } from "./bantu";

test("reimburse: ajukan, revisi, setujui, bayar, lalu pemohon melihat Dibayar", async ({ page, browser }, info) => {
  const harga = 100_000 + (Date.now() % 90_000), rp = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Ajukan Reimburse" })).toBeVisible();
  await isiPembelian(page, { nama: `Uji ${info.project.name}`, kebutuhan: "Suku cadang uji", tim: ["FW", "RP", "VTOL"], tanggal: wib(1) });
  await sehat(page, "langkah 1");
  await maju(page, "Lanjut");

  await unggah(page, "Berkas Nota pembelian", await photo("nota-toko.jpg"));
  await page.getByLabel("Banyak jenis barang").fill("2");
  await page.getByLabel("Banyak jenis barang").press("Enter");
  await page.getByLabel("Nama barang").nth(0).fill("Baut uji");
  await page.getByLabel("Harga satuan").nth(0).fill(String(harga));
  await page.getByLabel("Nama barang").nth(1).fill("Lem uji");
  await page.getByLabel("Jumlah").nth(1).fill("2,5");
  await page.getByLabel("Harga satuan").nth(1).fill("1000");
  await maju(page, "Lanjut");
  await expect(page.getByText("Unggah screenshot chat ACC kapten.")).toBeVisible();
  await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc-kapten.jpg"));
  await sehat(page, "langkah 2");
  await maju(page, "Lanjut");

  await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh");
  await page.getByLabel("Nomor rekening").fill("0012 3456 78");
  await page.getByLabel("Nama pemilik rekening").fill("Uji Fiktif");
  await maju(page, "Periksa dan kirim");
  await expect(page.getByText("Centang pernyataan dulu.")).toBeVisible();
  await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();
  await sehat(page, "langkah 3");
  await maju(page, "Periksa dan kirim");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(rp(harga + 2500));
  await expect(dialog).not.toContainText("0012345678");
  await dialog.getByRole("button", { name: /Kirim/ }).click();
  const kode = (await page.getByTestId("kode").textContent())!, token = (await page.getByTestId("token").textContent())!;
  expect(kode).toMatch(/^RB-2627-\d{4}$/);
  await sehat(page, "tanda terima");

  const b2 = await staffPage(browser, "b2", page);
  await b2.goto("/bendahara/pengajuan");
  await bukaTransaksi(b2, kode);
  await expect(b2.getByRole("heading", { name: kode })).toBeVisible();
  const url = b2.url();
  await sehat(b2, "detail transaksi");
  await b2.getByRole("button", { name: "Minta revisi" }).click();
  await b2.getByRole("dialog").getByLabel("Alasan untuk pemohon").fill("Jumlah baut belum sesuai nota");
  await b2.getByRole("button", { name: "Kirim permintaan" }).click();
  await expect(b2.getByText("Jumlah baut belum sesuai nota").first()).toBeVisible();

  const cek = async () => {
    await page.goto("/status");
    await page.getByLabel("Kode pengajuan").fill(kode);
    await page.getByLabel("Token pelacakan").fill(token);
    await page.getByRole("button", { name: "Cek status" }).click();
  };
  await cek();
  await expect(page.getByText("Jumlah baut belum sesuai nota")).toBeVisible();
  await sehat(page, "status");
  await page.getByRole("button", { name: "Perbaiki pengajuan" }).click();
  await maju(page, "Lanjut");
  await page.getByLabel("Jumlah").nth(0).fill("2");
  await maju(page, "Lanjut");
  await expect(page.getByText("Kosongkan untuk tetap memakai •••• 5678.")).toBeVisible();
  await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();
  await maju(page, "Periksa dan kirim");
  await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click();
  await expect(page.getByRole("heading", { name: "Revisi terkirim" })).toBeVisible();

  const total = harga * 2 + 2500;
  await b2.goto(url);
  await b2.getByRole("button", { name: "Setujui", exact: true }).click();
  await b2.getByRole("dialog").getByRole("button", { name: "Setujui" }).click();
  await expect(b2.getByText("Menunggu pembayaran oleh Bendahara 1.")).toBeVisible();

  const b1 = await staffPage(browser, "b1", page);
  await b1.goto(url);
  await b1.getByRole("button", { name: "Proses pembayaran" }).click();
  await b1.getByRole("dialog").getByRole("button", { name: "Ambil" }).click();
  await b1.getByRole("button", { name: "Tampilkan rekening" }).click();
  await expect(b1.getByText("0012345678")).toBeVisible();
  await b1.getByLabel(/^Nomor referensi/).fill(`UJI${info.project.name}${Date.now()}`);
  await unggah(b1, "Berkas Bukti transfer", await photo("struk.jpg"));
  await sehat(b1, "panel pembayaran");
  await b1.getByRole("button", { name: "Simpan pembayaran" }).click();
  await expect(b1.getByText("Terkonfirmasi", { exact: true })).toBeVisible();
  await expect(b1.getByRole("button", { name: "Proses pembayaran" })).toHaveCount(0);

  await cek();
  await expect(page.getByRole("status").getByText("Dibayar", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText(rp(total));
});

test("langsung: bendahara mencatat pembelian, muncul di riwayat sekali", async ({ page, browser }, info) => {
  const b1 = await staffPage(browser, "b1", page), harga = 200_000 + (Date.now() % 90_000), nama = `Langsung ${info.project.name} ${harga}`;
  await b1.goto("/bendahara/catat");
  await b1.getByRole("radio", { name: /Langsung/ }).check();
  await isiPembelian(b1, { nama, kebutuhan: "Alat uji", tim: ["UMUM"], tanggal: wib(0) });
  await maju(b1, "Lanjut");
  await unggah(b1, "Berkas Nota pembelian", await photo("nota.jpg"));
  await b1.getByLabel("Nama barang").fill("Tang uji");
  await b1.getByLabel("Harga satuan").fill(String(harga));
  await maju(b1, "Lanjut");
  await b1.getByLabel("Sumber dana").fill("Kas APTRG");
  await expect(b1.getByLabel(/^Nominal dibayar/)).toHaveValue(harga.toLocaleString("id-ID"));
  await b1.getByLabel("Tanggal bayar").fill(wib(0));
  await b1.getByLabel(/^Nomor referensi/).fill(`PL${harga}${info.project.name}`);
  await unggah(b1, "Berkas Bukti pembayaran", await photo("bukti.jpg"));
  await sehat(b1, "catat langsung");
  await maju(b1, "Periksa dan simpan");
  await b1.getByRole("dialog").getByRole("button", { name: /Simpan|Kirim/ }).click();
  await expect(b1.getByRole("heading", { name: /PL-2627-\d{4} tersimpan/ })).toBeVisible();
  await b1.goto(`/bendahara/riwayat?q=${encodeURIComponent(nama)}`);
  await expect(b1.getByText(/^PL-2627-\d{4}$/).filter({ visible: true })).toHaveCount(1);
  await bukaTransaksi(b1, /PL-2627-/);
  await expect(b1.getByText("Terkonfirmasi", { exact: true })).toBeVisible();
});

test("semua halaman bendahara bersih di ukuran ini", async ({ page, browser }) => {
  const b2 = await staffPage(browser, "b2", page), errors: string[] = [];
  b2.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  b2.on("pageerror", (e) => errors.push(e.message));
  for (const p of ["", "/pengajuan", "/riwayat", "/catat", "/kas", "/mutasi", "/integrasi", "/pengaturan", "/lainnya"]) {
    await b2.goto(`/bendahara${p}`);
    await expect(b2.getByRole("heading", { level: 1 })).toBeVisible();
    await sehat(b2, `/bendahara${p}`);
  }
  expect(errors).toEqual([]);
});
