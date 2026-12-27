import { createHash, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { admin, isiPembelian, maju, PASSWORD, photo, sehat, staffPage, unggah, wib } from "./bantu";

const NOTA = "Berkas Nota pembelian";
const mulai = async (page: Page, nama: string, tanggal = wib(1)) => {
  await page.goto("/");
  await isiPembelian(page, { nama, kebutuhan: "Uji canggih", tim: ["UMUM"], tanggal });
  await maju(page, "Lanjut");
};
const kirim = async (page: Page) => {
  await unggah(page, "Berkas Screenshot ACC kapten", await photo("acc.jpg"));
  await maju(page, "Lanjut");
  await page.getByLabel("Bank atau e-wallet").fill("Bank Contoh"); await page.getByLabel("Nomor rekening").fill("0077001122"); await page.getByLabel("Nama pemilik rekening").fill("Uji Fiktif");
  await page.getByRole("checkbox", { name: /belum pernah diajukan/ }).check();
  await maju(page, "Periksa dan kirim"); await page.getByRole("dialog").getByRole("button", { name: /Kirim/ }).click();
  await expect(page.getByTestId("kode")).toBeVisible();
};
const satuHalamanPdf = () => {
  const isi = "BT /F1 24 Tf 60 700 Td (INVOICE CONTOH FIKTIF) Tj ET";
  const obj = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${isi.length}>>stream\n${isi}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n"; const at: number[] = [];
  obj.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj${o}endobj\n`; });
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`);
};

test("foto nota mengisi barang, tetap bisa dikoreksi, dan peninjau melihat bedanya", async ({ page, browser }) => {
  const nama = `Nota AI ${Date.now()}`;
  await mulai(page, nama, wib(0));
  await unggah(page, NOTA, await photo("nota.jpg", 900));
  await expect(page.getByText(/dikirim ke layanan AI/)).toBeVisible();
  await page.getByRole("button", { name: "Baca nota" }).click();
  await expect(page.getByLabel("Nama barang")).toHaveCount(2);
  await expect(page.getByLabel("Nama barang").nth(1)).toHaveValue("Kabel AWG 22");
  await expect(page.getByLabel("Jumlah", { exact: true }).nth(1)).toHaveValue("2,5");
  await expect(page.getByText(/sama dengan total di nota, Rp\s?100\.000/)).toBeVisible();
  await expect(page.getByText("Tanggalnya beda dengan nota")).toBeVisible();
  await expect(page.getByRole("button", { name: /Baca nota/ })).toHaveCount(0);
  await sehat(page, "pembaca nota");
  // Yang dikirim tetap isian orangnya, bukan jawaban AI.
  await page.getByLabel("Harga satuan").nth(0).fill("1200");
  await expect(page.getByText("Jumlahnya belum sama dengan nota")).toBeVisible();
  await kirim(page);
  const { data: t } = await admin().from("transactions").select("id, total, purchase_date").eq("buyer_name", nama).single();
  expect(t).toMatchObject({ total: 110_000, purchase_date: wib(0) });
  const b2 = await staffPage(browser, "b2", page);
  await b2.goto(`/bendahara/transaksi/${t!.id}`);
  const beda = b2.getByText("Beda dengan foto nota").locator("..");
  await expect(beda).toContainText(/Total di nota Rp\s?100\.000, yang diajukan Rp\s?110\.000/);
  await expect(beda).toContainText("Tanggal di nota");
  await sehat(b2, "detail dengan beda nota");
});

test("beberapa nota: yang gagal tidak menghapus isian, tanggal bisa dipakai, muat ulang tidak menggandakan", async ({ page }) => {
  await mulai(page, "Nota AI banyak", wib(0));
  await page.getByLabel(NOTA, { exact: true }).setInputFiles([await photo("a.jpg", 900), await photo("b.jpg", 880), await photo("c.jpg", 860), await photo("d.jpg", 700)]);
  await expect(page.getByText("Terunggah")).toHaveCount(4);
  await page.getByLabel("Nama barang").fill("Sudah diketik"); await page.getByLabel("Harga satuan").fill("5000");
  await page.getByRole("button", { name: "Baca nota" }).click();
  await expect(page.getByText(/Pembaca nota sedang tidak bisa dipakai/)).toBeVisible();
  await expect(page.getByText("Nota 3 belum terbaca.")).toBeVisible();
  await expect(page.getByLabel("Nama barang")).toHaveCount(4);
  await expect(page.getByLabel("Nama barang").nth(0)).toHaveValue("Sudah diketik");
  // 25.000 dibagi 3 tidak bulat, jadi ditulis sebagai satu paket supaya totalnya tetap pas.
  await expect(page.getByLabel("Nama barang").nth(3)).toHaveValue("Lem (3 botol)");
  await expect(page.getByLabel("Harga satuan").nth(3)).toHaveValue("25.000");
  await expect(page.getByLabel("Nota untuk barang ini").nth(3).locator("option:checked")).toHaveText("Nota 2: b.jpg");
  await page.getByRole("button", { name: "Pakai tanggal nota" }).click();
  await expect(page.getByText("Tanggalnya beda dengan nota")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Baca nota" }).click();
  await expect(page.getByText("Nota 3 belum terbaca.")).toBeVisible();
  await expect(page.getByLabel("Nama barang")).toHaveCount(4);
});

test("nota orang lain tidak bisa dibaca, dan peninjauan nota butuh hak", async ({ page, browser }) => {
  const { data: f } = await admin().from("files").select("id").eq("kind", "NOTA").eq("status", "TERLAMPIR").limit(1).single();
  await mulai(page, "Nota orang lain"); await unggah(page, NOTA, await photo("nota.jpg", 900));
  const minta = (p: Page, url: string, data: object) => p.evaluate(async ([u, d]) => (await fetch(u as string, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) })).status, [url, data] as const);
  expect(await minta(page, "/api/nota", { scope: "baru", file_id: f!.id })).toBe(404);
  expect(await minta(page, "/api/bendahara/nota", { file_id: f!.id })).toBe(401);
  for (const who of ["b1", "lihat"] as const) { const p = await staffPage(browser, who, page); await p.goto("/bendahara"); expect(await minta(p, "/api/bendahara/nota", { file_id: f!.id })).toBe(403); }
});

test("peninjau membaca nota yang belum dibaca pengirimnya", async ({ page, browser }) => {
  const nama = `Nota tinjau ${Date.now()}`;
  await mulai(page, nama); await unggah(page, NOTA, await photo("nota.jpg", 900));
  await page.getByLabel("Nama barang").fill("Baut"); await page.getByLabel("Harga satuan").fill("100000");
  await kirim(page);
  const { data: t } = await admin().from("transactions").select("id").eq("buyer_name", nama).single();
  const b2 = await staffPage(browser, "b2", page);
  await b2.goto(`/bendahara/transaksi/${t!.id}`);
  await b2.getByRole("button", { name: "Cocokkan dengan foto nota" }).click();
  await expect(b2.getByText("Total di foto nota terbaca sama.")).toBeVisible();
  await expect(b2.getByRole("button", { name: "Cocokkan dengan foto nota" })).toHaveCount(0);
});

test("notifikasi: perangkat pemohon dan bendahara tersimpan, lalu dilepas", async ({ page, browser }) => {
  const nama = `Notif ${Date.now()}`, id = randomUUID();
  // Langganan asli butuh server Google. Yang diuji di sini alur layarnya dan penyimpanannya; pengirimannya sudah diuji terpisah dengan Chrome asli.
  const palsu = (kunci: string) => `(() => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/${kunci}", keys = { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) };
    const sub = { endpoint, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => { localStorage.removeItem("uji-sub"); return true; } };
    Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("uji-izin") ?? "default" });
    Notification.requestPermission = async () => { localStorage.setItem("uji-izin", "granted"); return "granted"; };
    PushManager.prototype.subscribe = async () => { localStorage.setItem("uji-sub", "1"); return sub; };
    PushManager.prototype.getSubscription = async () => localStorage.getItem("uji-sub") ? sub : null;
  })()`;
  const baris = async (kunci: string) => (await admin().from("push_subscriptions").select("user_id, transaction_id").eq("endpoint", `https://fcm.googleapis.com/fcm/send/${kunci}`)).data!;
  await page.addInitScript(palsu(`tamu-${id}`));
  await mulai(page, nama); await unggah(page, NOTA, await photo("nota.jpg"));
  await page.getByLabel("Nama barang").fill("Baut"); await page.getByLabel("Harga satuan").fill("9000");
  await kirim(page);
  await page.getByRole("button", { name: "Nyalakan notifikasi" }).click();
  await expect(page.getByText(/Sudah nyala/)).toBeVisible();
  await sehat(page, "tanda terima dengan notifikasi");
  const { data: t } = await admin().from("transactions").select("id").eq("buyer_name", nama).single();
  expect(await baris(`tamu-${id}`)).toEqual([{ user_id: null, transaction_id: t!.id }]);
  await page.getByRole("button", { name: "Matikan" }).click();
  await expect(page.getByRole("button", { name: "Nyalakan notifikasi" })).toBeVisible();
  expect(await baris(`tamu-${id}`)).toEqual([]);

  const b2 = await staffPage(browser, "b2", page);
  await b2.addInitScript(palsu(`staf-${id}`));
  await b2.goto("/bendahara/pengaturan");
  await b2.getByRole("button", { name: "Nyalakan notifikasi" }).click();
  await expect(b2.getByText(/Sudah nyala/)).toBeVisible();
  expect(await baris(`staf-${id}`)).toEqual([{ user_id: expect.any(String), transaction_id: null }]);
  // Beranda tidak menawarkannya lagi, dan peran lihat saja tidak pernah ditawari.
  await b2.goto("/bendahara"); await expect(b2.getByRole("heading", { name: "Beranda" })).toBeVisible();
  await expect(b2.getByText("Notifikasi di perangkat ini")).toHaveCount(0);
  const lihat = await staffPage(browser, "lihat", page);
  await lihat.goto("/bendahara/pengaturan"); await expect(lihat.getByRole("button", { name: "Nyalakan notifikasi" })).toHaveCount(0);
  await admin().from("push_subscriptions").delete().like("endpoint", `%${id}`);
});

test("LPJ: jumlahnya cocok dengan kas, bukti PDF ikut tergambar, dan bisa dicetak", async ({ page, browser }, info) => {
  const b1 = await staffPage(browser, "b1", page), ref = `LPJ-${Date.now()}`;
  const galat: string[] = []; b1.on("console", (m) => { if (m.type() === "error") galat.push(m.text()); });
  await b1.goto("/bendahara/catat");
  await b1.getByRole("radio", { name: /Langsung/ }).check();
  await isiPembelian(b1, { nama: "Uji LPJ", kebutuhan: ref, tim: ["UMUM"], tanggal: wib(0) });
  await maju(b1, "Lanjut");
  await unggah(b1, NOTA, await photo("nota.jpg"));
  await unggah(b1, "Berkas Invoice tambahan (opsional)", { name: "invoice.pdf", mimeType: "application/pdf", buffer: satuHalamanPdf() });
  await b1.getByLabel("Nama barang").fill("Cat"); await b1.getByLabel("Harga satuan").fill(String(40_000 + (Date.now() % 9000)));
  await maju(b1, "Lanjut"); await unggah(b1, "Berkas Bukti pembayaran", await photo("bukti.jpg"));
  await maju(b1, "Periksa dan simpan"); await b1.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
  await expect(b1.getByRole("link", { name: "Buka detail" })).toBeVisible();

  await b1.goto(`/bendahara/lpj?from=${wib(0)}&to=${wib(0)}`);
  await expect(b1.getByRole("button", { name: "Cetak atau simpan PDF" })).toBeEnabled({ timeout: 30_000 });
  await expect(b1.getByText(/bukti gagal dimuat/)).toHaveCount(0);
  const bagian = b1.getByRole("region", { name: /Bukti nomor/ }).filter({ hasText: ref });
  await expect(bagian.getByAltText(/Invoice, halaman 1/)).toBeVisible();
  await expect(bagian.getByText(/Bukti bayar/i)).toHaveCount(0);
  await sehat(b1, "LPJ");
  // Jumlah daftar transaksi harus sama dengan uang keluar di ringkasan kas.
  const angka = (s: string | null) => Number(s!.replace(/[^\d-]/g, ""));
  const keluar = await Promise.all(["Reimburse", "Pembelian langsung"].map(async (k) => Math.abs(angka(await b1.getByRole("row", { name: new RegExp(`^${k}`) }).getByRole("cell").textContent()))));
  expect(angka(await b1.getByTestId("lpj-jumlah").textContent())).toBe(keluar[0]! + keluar[1]!);
  await b1.pdf({ path: info.outputPath("lpj.pdf"), preferCSSPageSize: true, printBackground: true });
  expect(galat).toEqual([]);
  await b1.goto(`/bendahara/lpj?from=${wib(0)}&transfer=1`);
  await expect(b1.getByText(/memuat nomor rekening penerima/)).toBeVisible();
  await expect(b1.getByRole("region", { name: /Bukti nomor/ }).filter({ hasText: ref }).getByAltText(/Bukti/).last()).toBeVisible();
});

test("Beranda memperkirakan kapan anggaran tim habis", async ({ page, browser }) => {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data: { user } } = await db.auth.signInWithPassword({ email: "b1.demo@contoh.test", password: PASSWORD });
  for (const [hari, nominal] of [[45, 151_000], [20, 152_000], [2, 153_000]] as const) {
    const { data: s } = await admin().from("upload_sessions").insert({ token_hash: randomUUID(), created_by: user!.id, expires_at: new Date(Date.now() + 36e5).toISOString() }).select("id").single();
    const berkas = async (kind: string) => { const id = randomUUID(), foto = (await photo("uji.jpg")).buffer; expect((await admin().storage.from("bukti").upload(`${s!.id}/${id}`, foto, { contentType: "image/jpeg" })).error).toBeNull(); const { error } = await admin().from("files").insert({ id, upload_session_id: s!.id, kind, status: "TERVERIFIKASI", storage_path: `${s!.id}/${id}`, original_name: "uji.jpg", mime: "image/jpeg", size_bytes: foto.length, md5: createHash("md5").update(foto).digest("hex"), sha256: randomUUID() }); expect(error).toBeNull(); return id; };
    const { error } = await db.rpc("record_transaction", { p: {
      idempotency_key: randomUUID(), payload_hash: "uji", tracking_hash: null, upload_session_id: s!.id, buyer_name: "Uji laju", contact_wa: null, purpose: "Uji laju belanja", team_ids: ["lela"], purchase_date: wib(hari), late_reason: "", duplicate_note: "",
      items: [{ name: "Bahan", qty: "1", unit: "pcs", unit_price: nominal, receipt_file_id: await berkas("NOTA") }], acc_file_id: null, invoice_file_ids: [], kind: "LANGSUNG", recipient: null, fund_source: "Kas APTRG",
      payment: { amount: nominal, paid_on: wib(hari), reference: `LAJU-${randomUUID().slice(0, 8)}`, proof_file_id: await berkas("BUKTI_BAYAR"), note: "" } } });
    expect(error).toBeNull();
  }
  const b2 = await staffPage(browser, "b2", page);
  await b2.goto("/bendahara");
  await expect(b2.getByRole("listitem").filter({ hasText: "LELA" }).getByText(/anggarannya habis/)).toBeVisible();
  await sehat(b2, "Beranda dengan perkiraan");
});
