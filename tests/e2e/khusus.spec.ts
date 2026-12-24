import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { admin, auth, isiPembelian, maju, photo, sehat, unggah, wib } from "./bantu";

const APP = "http://localhost:3100";
test("tamu tidak bisa membuka data, bukti, atau aksi bendahara", async ({ request, page }) => {
  const { data: f } = await admin().from("files").select("id, storage_path").eq("status", "TERLAMPIR").eq("in_storage", true).limit(1).single();
  expect((await request.get(`/api/bendahara/berkas/${f!.id}`, { maxRedirects: 0 })).status()).toBeGreaterThanOrEqual(401);
  const base = process.env.SUPABASE_URL!, anon = { apikey: process.env.SUPABASE_ANON_KEY! };
  for (const path of [`public/bukti/${f!.storage_path}`, `authenticated/bukti/${f!.storage_path}`]) expect((await request.get(`${base}/storage/v1/object/${path}`, { headers: anon })).ok()).toBe(false);
  for (const t of ["transactions", "transaction_secrets", "files", "profiles", "settings"]) expect((await request.get(`${base}/rest/v1/${t}?select=*`, { headers: anon })).ok(), t).toBe(false);
  for (const fn of ["submit_guest", "track_status", "track_many", "track_by_wa", "guest_profile", "withdraw_guest", "login_email"]) expect((await request.post(`${base}/rest/v1/rpc/${fn}`, { headers: anon, data: {} })).ok(), fn).toBe(false);
  for (const u of ["aksi/review", "bayar", "rekening", "catat", "integrasi", "kabari"]) expect((await request.post(`/api/bendahara/${u}`, { headers: { origin: APP }, data: {} })).status(), u).toBeGreaterThanOrEqual(401);
  expect((await request.get("/api/bendahara/ekspor", { maxRedirects: 0 })).status()).toBeGreaterThanOrEqual(401);
  expect((await request.get("/api/cron")).ok()).toBe(false);
  await page.goto("/bendahara/kas");
  await expect(page).toHaveURL(/\/masuk/);
});
test("permintaan lintas situs ditolak walau punya sesi", async ({ browser }) => {
  const c = await browser.newContext({ storageState: auth("b2") });
  for (const origin of ["https://jahat.test", ""]) expect((await c.request.post(`${APP}/api/bendahara/aksi/settings`, { headers: origin ? { origin } : {}, data: {} })).status()).toBe(403);
});
test("B2 tidak bisa membayar atau membuka rekening, CSV tanpa rekening penuh", async ({ browser }) => {
  const c = await browser.newContext({ storageState: auth("b2") }), h = { origin: APP };
  const { data: t } = await admin().from("transactions").select("id").eq("kind", "REIMBURSE").limit(1).single();
  expect((await c.request.post(`${APP}/api/bendahara/rekening`, { headers: h, data: { id: t!.id } })).status()).toBe(403);
  expect((await c.request.post(`${APP}/api/bendahara/aksi/claim`, { headers: h, data: { p_id: t!.id, p_mode: "MANDIRI" } })).status()).toBe(403);
  const csv = await c.request.get(`${APP}/api/bendahara/ekspor`);
  expect(csv.ok()).toBe(true);
  const text = await csv.text();
  expect(text).toContain("RB-2627-0001");
  expect(text).not.toContain("0012345678");
});
test("link salah tidak membocorkan apakah kode ada", async ({ request }) => {
  const send = async (code: string) => { const r = await request.post("/api/status", { headers: { origin: APP, "x-real-ip": "10.9.9.1" }, data: { link: `${code}.${"A".repeat(32)}` } }); return [r.status(), await r.text()]; };
  expect(await send("RB-2627-0001")).toEqual(await send("RB-2627-9999"));
});
test("tebakan nomor WA dibatasi per kode walau alamatnya berganti", async ({ request }) => {
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await request.post("/api/status", { headers: { origin: APP, "x-real-ip": `10.8.0.${i}` }, data: { code: "RB-2627-9998", wa: `08120000${1000 + i}` } })).status());
  expect(codes.slice(10)).toEqual([429, 429]);
  for (const u of ["revisi/buka", "pengajuan/batal"]) expect((await request.post(`/api/${u}`, { headers: { origin: APP, "x-real-ip": "10.8.1.1" }, data: { code: "RB-2627-0001" } })).status(), u).toBe(404);
});
test("setelah login kembali ke halaman tujuan, tapi tidak ke situs lain", async ({ browser }) => {
  const { PASSWORD } = await import("./bantu");
  for (const [lanjut, tujuan] of [["/bendahara/riwayat?q=RB-2627-0001", "/bendahara/riwayat?q=RB-2627-0001"], ["//jahat.test/bendahara", "/bendahara"]] as const) {
    const page = await (await browser.newContext()).newPage();
    await page.goto(lanjut.startsWith("//") ? `/masuk?lanjut=${encodeURIComponent(lanjut)}` : lanjut);
    await page.getByLabel("Username").fill("b2.demo");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(`${APP}${tujuan}`);
  }
});
test("pengajuan kedua memakai rekening tersimpan, lalu bisa dibatalkan", async ({ page }) => {
  const nota = await photo("nota.jpg"), nama = `Uji ulang ${Date.now()}`;
  const ajukan = async (kedua: boolean) => {
    await page.goto("/");
    if (kedua) { await expect(page.getByLabel("Nama pembeli")).toHaveValue(nama); await page.getByLabel("Kebutuhan").fill("Pembelian kedua"); await page.getByRole("button", { name: "Hari ini" }).click(); }
    else await isiPembelian(page, { nama, kebutuhan: "Pembelian pertama", tim: ["UMUM"], tanggal: wib(0) });
    await maju(page, "Lanjut");
    await unggah(page, "Berkas Nota pembelian", nota);
    await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
    await page.getByLabel("Nama barang").fill("Kabel uji");
    await page.getByLabel("Harga satuan").fill("15000");
    await maju(page, "Lanjut");
    if (kedua) await expect(page.getByLabel("Nomor rekening")).toHaveValue("");
    else { await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh"); await page.getByLabel("Nomor rekening").fill("0077001122"); await page.getByLabel("Nama pemilik rekening").fill("Uji Fiktif"); }
    await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();
    if (kedua) {
      await page.getByLabel("Bank atau e-wallet").fill("Bank Lain");
      await maju(page, "Periksa dan kirim");
      await expect(page.getByText("Banknya diganti. Isi juga nomor rekeningnya.")).toBeVisible();
      await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh");
    }
    await maju(page, "Periksa dan kirim");
    await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click();
    return (await page.getByTestId("kode").textContent())!;
  };
  const pertama = await ajukan(false);
  const kode = await ajukan(true);
  // Yang tersimpan hanya versi kecilnya, isinya cocok dengan catatan, dan nota yang sama tetap dikenali.
  const { data: berkas } = await admin().from("transactions").select("files!files_transaction_id_fkey(kind, mime, storage_path, size_bytes, md5, sha256)").in("code", [pertama, kode]);
  const semua = berkas!.flatMap((t) => t.files), simpan = admin().storage.from("bukti");
  expect(semua).toHaveLength(4);
  for (const f of semua) {
    const isi = Buffer.from(await (await simpan.download(f.storage_path)).data!.arrayBuffer());
    expect(f).toMatchObject({ mime: "image/webp", size_bytes: isi.length, md5: createHash("md5").update(isi).digest("hex") });
    expect((await simpan.download(f.storage_path.replace(/\.webp$/, ""))).error).toBeTruthy();
  }
  expect(new Set(semua.filter((f) => f.kind === "NOTA").map((f) => f.sha256)).size).toBe(1);
  const { data: t } = await admin().from("transactions").select("id, recipient_last4").eq("code", kode).single();
  expect(t!.recipient_last4).toBe("1122");
  await page.goto("/status");
  const kartu = page.getByRole("listitem").filter({ hasText: kode });
  await kartu.getByRole("button", { name: "Batalkan pengajuan" }).click();
  await page.getByRole("button", { name: "Ya, batalkan" }).click();
  await expect(kartu.getByRole("heading", { name: "Dibatalkan" })).toBeVisible();
  await sehat(page, "status dibatalkan");
});
test("beberapa nota dipilih sekaligus, dan klik tidak meleset setelah isian salah diperbaiki", async ({ page }) => {
  await page.goto("/");
  await maju(page, "Lanjut");
  await expect(page.getByText("Isi kebutuhan minimal 3 karakter.")).toBeVisible();
  await page.getByLabel("Nama pembeli").fill("Uji banyak nota");
  await page.getByLabel(/^Nomor WhatsApp/).fill("0812 0000 0000");
  await page.getByLabel("Kebutuhan").fill("Uji unggah");
  await expect(page.getByText("Isi kebutuhan minimal 3 karakter.")).toBeHidden();
  await page.getByRole("checkbox", { name: "FW", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "FW", exact: true })).toBeChecked();
  await expect(page.getByText("Pilih minimal satu tim.")).toBeHidden();
  await page.getByRole("button", { name: "Hari ini" }).click();
  await expect(page.getByText("Isi tanggal.")).toBeHidden();
  await maju(page, "Lanjut");
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles(await Promise.all([1, 2, 3, 4].map((n) => photo(`nota-${n}.jpg`))));
  await page.getByLabel("Berkas Screenshot ACC kapten", { exact: true }).setInputFiles(await photo("acc.jpg"));
  await expect(page.getByText("Terunggah")).toHaveCount(5);
  await page.getByLabel("Berkas Invoice tambahan (opsional)", { exact: true }).setInputFiles({ name: "foto.heic", mimeType: "image/heic", buffer: Buffer.from("bukan foto") });
  await expect(page.getByText("Foto ini tidak bisa dibuka di perangkatmu.")).toBeVisible();
});
test("jumlah barang bisa dikecilkan, lebih dari tiga tim, dan bank dipilih dari dropdown", async ({ page }) => {
  await page.goto("/");
  await isiPembelian(page, { nama: "Uji form", kebutuhan: "Cek revisi form", tim: ["FW", "RP", "VTOL", "LELA", "UMUM"], tanggal: wib(0) });
  await maju(page, "Lanjut");
  const banyak = page.getByLabel("Banyak jenis barang"), baris = page.getByLabel("Nama barang");
  await banyak.fill("6"); await banyak.blur();
  await expect(baris).toHaveCount(6);
  await baris.nth(0).fill("Baut uji"); await baris.nth(4).fill("Barang kelima");
  await banyak.fill("2"); await banyak.blur();
  await expect(baris).toHaveCount(2);
  await expect(baris.nth(0)).toHaveValue("Baut uji");
  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(baris).toHaveCount(6);
  await expect(baris.nth(4)).toHaveValue("Barang kelima");
  await banyak.fill("0"); await banyak.blur();
  await expect(banyak).toHaveValue("6");
  await banyak.fill("1"); await banyak.press("Enter");
  await expect(baris).toHaveCount(1);
  await page.getByLabel("Berkas Nota pembelian", { exact: true }).setInputFiles({ name: "besar.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(3.5 * 1024 * 1024) });
  await expect(page.getByText("PDF lebih dari 3 MB")).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "besar.pdf" }).getByRole("button", { name: /Hapus/ }).click();
  await unggah(page, "Berkas Nota pembelian", await photo("nota.jpg"));
  await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await page.getByLabel("Harga satuan").fill("50000");
  await expect(page.getByText("Dibagi ke 5 tim")).toBeVisible();
  await maju(page, "Lanjut");
  const bank = page.getByRole("combobox", { name: "Bank atau e-wallet" });
  await page.getByRole("button", { name: "Buka daftar pilihan" }).click();
  await expect(page.getByRole("option", { name: "SeaBank" })).toBeVisible();
  await sehat(page, "dropdown bank");
  await page.getByRole("option", { name: "SeaBank" }).click();
  await expect(bank).toHaveValue("SeaBank");
  await expect(page.getByRole("option")).toHaveCount(0);
  await bank.fill("bjb"); await bank.press("ArrowDown"); await bank.press("Enter");
  await expect(bank).toHaveValue("bank bjb");
  await bank.fill("Bank Desa Uji");
  await expect(page.getByText("tetap bisa dipakai")).toBeVisible();
});
test("Excel memakai kolom spreadsheet, tanpa rekening penuh dan tanpa rumus", async ({ browser }) => {
  const c = await browser.newContext({ storageState: auth("b2") });
  const { data: t } = await admin().from("transactions").select("id, purpose").eq("code", "RB-2627-0001").single();
  await admin().from("transactions").update({ purpose: "=1+1 <uji> & lain" }).eq("id", t!.id);
  const r = await c.request.get(`${APP}/api/bendahara/ekspor?format=xlsx&q=RB-2627-0001`);
  await admin().from("transactions").update({ purpose: t!.purpose }).eq("id", t!.id);
  expect(r.ok()).toBe(true);
  const text = Object.fromEntries(Object.entries(unzipSync(await r.body())).map(([k, v]) => [k, strFromU8(v)])), all = Object.values(text).join("\n");
  for (const s of ["Reimburse", "Langsung", "Barang", "Beban per tim"]) expect(text["xl/workbook.xml"]).toContain(`name="${s}"`);
  for (const h of ["Cap waktu", "Kebutuhan / Tim Lomba", "Nominal Harga (Rp)", "Rekening Tujuan", "INVOICE", "RB-2627-0001", "FW, RP, VTOL", "=1+1 &lt;uji&gt; &amp; lain", "••••0012"]) expect(all).toContain(h);
  expect(all).not.toMatch(/<f[ >]/);
});
test("peran lihat saja membuka semua halaman tanpa tombol tindakan, dan server menolaknya", async ({ browser }) => {
  const c = await browser.newContext({ storageState: auth("lihat"), viewport: { width: 390, height: 844 } }), page = await c.newPage(), h = { origin: APP };
  const { data: t } = await admin().from("transactions").select("id").eq("code", "RB-2627-0001").single();
  for (const p of ["", "/pengajuan", "/riwayat", "/kas", "/mutasi", "/pengaturan", "/lainnya", "/integrasi", "/catat", `/transaksi/${t!.id}`]) {
    await page.goto(`/bendahara${p}`);
    await sehat(page, `lihat saja ${p || "beranda"}`);
    await expect(page.getByRole("main").getByRole("button", { name: /Setujui|Tolak|Minta revisi|Proses|Ambil|Siapkan pesan|WhatsApp|Ubah|Tambah|Catat|Impor|Sinkron|Pratinjau|Batalkan|Verifikasi$/ })).toHaveCount(0);
  }
  await page.goto("/bendahara/lainnya");
  await expect(page.getByRole("link", { name: "Kas dan anggaran" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Catat transaksi|Integrasi/ })).toHaveCount(0);
  const post = (path: string, data: object) => c.request.post(`${APP}/api/bendahara/${path}`, { headers: h, data });
  expect((await post("kabari", { id: t!.id })).status()).toBe(403);
  expect((await post("rekening", { id: t!.id })).status()).toBe(403);
  for (const action of ["sinkron", "pratinjau", "siapkan", "putuskan", "baca_form"]) expect((await post("integrasi", { action })).status(), action).toBe(403);
  expect((await post("aksi/review", { p_id: t!.id, p_version: 1, p_decision: "SETUJUI" })).status()).toBe(403);
  expect((await c.request.get(`${APP}/api/bendahara/ekspor?format=xlsx`)).status()).toBe(200);
});
test("tebakan password dan nomor WA dibatasi, tanpa mengunci orang lain", async ({ request }) => {
  const kirim = async (url: string, ip: string, data: object) => (await request.post(url, { headers: { origin: APP, "x-real-ip": ip }, data })).status();
  const username = `tebak.${Date.now()}`, kode = `RB-2627-${10_000 + (Date.now() % 80_000)}`, masuk = (ip: string) => kirim("/api/masuk", ip, { username, password: "salah-semua-123" });
  const login = [], wa = [];
  for (let i = 0; i < 11; i++) login.push(await masuk("10.9.9.2"));
  expect(login).toEqual([...Array(10).fill(401), 429]);
  expect(await masuk("10.9.9.3")).toBe(401);
  for (let i = 0; i < 11; i++) wa.push(await kirim("/api/status", "10.9.9.4", { code: kode, wa: `0812000000${10 + i}` }));
  expect(wa).toEqual([...Array(10).fill(404), 429]);
});
test("berkas palsu ditolak dan bisa dihapus", async ({ page }) => {
  await page.goto("/");
  await isiPembelian(page, { nama: "Uji berkas", kebutuhan: "Cek berkas", tim: ["UMUM"], tanggal: wib(0) });
  await maju(page, "Lanjut");
  await page.getByLabel("Berkas Nota pembelian").setInputFiles({ name: "palsu.pdf", mimeType: "application/pdf", buffer: Buffer.from("<script>alert(1)</script>") });
  const row = page.getByRole("listitem").filter({ hasText: "palsu.pdf" });
  await expect(row.getByRole("alert")).toBeVisible();
  await row.getByRole("button", { name: "Hapus palsu.pdf" }).click();
  await expect(row).toHaveCount(0);
});
test("kamera, koneksi lambat, unggahan putus, dan respons hilang tidak menggandakan pengajuan", async ({ page, context }) => {
  await page.goto("/");
  const nama = `Uji putus ${Date.now()}`;
  await isiPembelian(page, { nama, kebutuhan: "Cek koneksi", tim: ["UMUM"], tanggal: wib(7) });
  await expect(page.getByText("Pengajuan ini terlambat")).toBeVisible();
  await page.getByLabel("Alasan terlambat").fill("Nota baru diterima");
  await maju(page, "Lanjut");
  const camera = page.getByLabel("Kamera Nota pembelian");
  await expect(camera).toHaveAttribute("capture", "environment");
  await expect(camera).toHaveAttribute("accept", "image/*");

  // Unggahan pertama putus, lalu diulang lewat koneksi 3G lambat.
  await page.route("**/storage/v1/object/upload/**", (r) => r.abort(), { times: 1 });
  await camera.setInputFiles(await photo("kamera.jpg", 1600));
  await expect(page.getByText("Unggahan terputus. Coba lagi.")).toBeVisible();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 60_000, uploadThroughput: 60_000 });
  await page.getByRole("button", { name: "Coba lagi unggah kamera.jpg" }).click();
  await expect(page.getByText(/^Mengunggah \d+%$/)).toBeVisible();
  await expect(page.getByText("Terunggah")).toBeVisible({ timeout: 45_000 });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await page.getByLabel("Nama barang").fill("Kabel uji");
  await page.getByLabel("Harga satuan").fill("12000");
  await maju(page, "Lanjut");
  await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh");
  await page.getByLabel("Nomor rekening").fill("0099887766");
  await page.getByLabel("Nama pemilik rekening").fill("Uji Fiktif");
  await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();

  await context.setOffline(true);
  await expect(page.getByText(/offline|koneksi/i).first()).toBeVisible();
  await context.setOffline(false);

  // Server menyimpan, tetapi responsnya tidak pernah sampai.
  await page.route("**/api/pengajuan", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
  const kirim = async () => { await maju(page, "Periksa dan kirim"); await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click(); };
  await kirim();
  await expect(page.getByText(/tidak akan membuat pengajuan ganda/)).toBeVisible();
  await expect(page.getByLabel("Nomor rekening")).toHaveValue("0099887766");
  await kirim();
  await expect(page.getByTestId("kode")).toBeVisible();
  expect((await admin().from("transactions").select("id", { count: "exact", head: true }).eq("buyer_name", nama)).count).toBe(1);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toContain("0099887766");
});
test("langkah pertama bisa diselesaikan hanya dengan keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nama pembeli").focus();
  const focused = () => page.evaluate(() => { const e = document.activeElement as HTMLElement, s = getComputedStyle(e); return s.outlineStyle !== "none" && s.outlineWidth !== "0px" || s.boxShadow !== "none"; });
  await page.keyboard.type("Uji Keyboard");
  await page.keyboard.press("Tab"); await page.keyboard.type("081200000000");
  await page.keyboard.press("Tab"); await page.keyboard.type("Cek keyboard");
  await page.keyboard.press("Tab");
  expect(await focused()).toBe(true);
  await page.keyboard.press("Space");
  await page.getByLabel("Tanggal pembelian").fill(wib(0));
  await page.getByLabel("Tanggal pembelian").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Barang dan bukti" })).toBeFocused();
});
test("tombol sentuh di form minimal 44 px", async ({ page }) => {
  await page.goto("/");
  const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main button, main a, main label:has(input[type=checkbox], input[type=radio]), main input:not([type=checkbox]):not([type=radio]):not([type=file]), header a")]
    .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => `${e.tagName} ${e.textContent || e.id} ${e.getBoundingClientRect().height}`));
  expect(small).toEqual([]);
  await sehat(page, "beranda");
});
test("keluar menutup akses", async ({ browser }) => {
  // Sesi sendiri supaya berkas sesi tes lain tidak ikut mati.
  const { PASSWORD } = await import("./bantu");
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await page.goto("/masuk");
  await page.getByLabel("Username").fill("b2.demo");
  await page.getByLabel("Password", { exact: true }).fill("salah-sekali-1");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.getByText(/salah/i)).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/bendahara$/);
  await page.getByRole("button", { name: "Keluar" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/masuk/);
  await page.goto("/bendahara");
  await expect(page).toHaveURL(/\/masuk/);
});
