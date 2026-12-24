import { describe, expect, it } from "vitest";
import { guessMapping, mapRows, parseAmount, parseCsv, parseDate } from "@/lib/csv";
import { csvCell, deadlineFor, isLate, newsMessage, normalizeWa, rupiah, splitByTeam, statusLink, subtotal, wibDate, whatsappMessage, whatsappUrl } from "@/lib/domain";
import { guestReimburseSchema, guestSubmitSchema, linkSchema, lookupSchema } from "@/lib/schema";

describe("tenggat WIB", () => {
  it("H+5 masih tepat waktu, H+6 terlambat", () => {
    expect(deadlineFor("2026-01-10")).toBe("2026-01-15");
    expect(isLate("2026-01-10", new Date("2026-01-15T16:59:59.999Z"))).toBe(false);
    expect(isLate("2026-01-10", new Date("2026-01-15T17:00:00Z"))).toBe(true);
    expect(deadlineFor("2026-12-29")).toBe("2027-01-03");
    expect(wibDate(new Date("2026-12-31T17:30:00Z"))).toBe("2027-01-01");
  });
});
describe("uang", () => {
  it("membagi rata tanpa kehilangan rupiah, urutan ID konsisten", () => {
    expect(splitByTeam(100_000, ["vtol", "fw", "rp"])).toEqual([{ teamId: "fw", amount: 33_334 }, { teamId: "rp", amount: 33_333 }, { teamId: "vtol", amount: 33_333 }]);
    for (let total = 0; total < 200; total++) for (let n = 1; n <= 3; n++) expect(splitByTeam(total, ["a", "b", "c"].slice(0, n)).reduce((s, x) => s + x.amount, 0)).toBe(total);
  });
  it("menghitung subtotal desimal tanpa galat biner", () => {
    expect(subtotal("2,5", 20_000)).toBe(50_000);
    expect(subtotal("1.005", 1000)).toBe(1005);
    expect(subtotal("0,333", 1)).toBe(0);
    expect(subtotal("0,5", 1)).toBe(1);
    expect(subtotal("abc", 1000)).toBe(0);
  });
  it("memformat rupiah id-ID", () => { expect(rupiah(1_250_000)).toBe("Rp1.250.000"); expect(rupiah(-500)).toBe("-Rp500"); });
});
describe("WhatsApp", () => {
  it("menormalkan nomor dan meng-encode pesan tanpa data sensitif", () => {
    expect(normalizeWa("0812-3456 7890")).toBe("6281234567890");
    expect(normalizeWa("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizeWa("021 555")).toBeNull();
    const m = whatsappMessage({ name: "Uji & Co", code: "RB-2627-0001", teams: ["FW", "TUBITAK / TECHNOFEST"], purchaseDate: "2026-01-10", total: 100_000, itemCount: 2 });
    expect(m).toBe("Halo Bendahara APTRG, saya Uji & Co mengajukan reimburse RB-2627-0001 untuk FW, TUBITAK / TECHNOFEST pada 10 Jan 2026. Total Rp100.000 untuk 2 jenis barang. Mohon dicek di dashboard. Terima kasih.");
    expect(new URL(whatsappUrl("6281234567890", m)).searchParams.get("text")).toBe(m);
  });
});
describe("validasi", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const valid = { kind: "REIMBURSE", buyer_name: "Uji", contact_wa: "081234567890", purpose: "Baut", team_ids: ["fw"], purchase_date: "2026-01-10", late_reason: "", items: [{ name: "Baut", qty: "1", unit: "pcs", unit_price: 1000, receipt_file_id: id }], acc_file_id: id, invoice_file_ids: [], recipient: { bank: "Bank", account: "0012 3456 78", name: "Uji" }, declared: true, idempotency_key: id };
  it("mempertahankan nol di depan rekening", () => expect(guestReimburseSchema.parse(valid).recipient.account).toBe("0012345678"));
  it("rekening wajib untuk reimburse, tidak diminta untuk pembelian langsung", () => {
    const { recipient: _r, ...tanpa } = valid;
    void _r;
    expect(guestSubmitSchema.safeParse(tanpa).success).toBe(false);
    expect(guestSubmitSchema.parse({ ...valid, kind: "LANGSUNG" })).not.toHaveProperty("recipient");
    expect(guestSubmitSchema.safeParse({ ...tanpa, kind: "LANGSUNG", acc_file_id: "" }).success).toBe(false);
  });
  it("menolak pecahan rupiah, tim ganda, tanggal palsu, dan ACC kosong", () => {
    for (const bad of [{ items: [{ ...valid.items[0], unit_price: 10.5 }] }, { team_ids: ["fw", "fw"] }, { purchase_date: "2026-02-31" }, { acc_file_id: "" }, { items: [] }, { declared: false }]) expect(guestSubmitSchema.safeParse({ ...valid, ...bad }).success).toBe(false);
  });
  it("link status dan kabar WhatsApp bisa dibuka lagi", () => {
    const link = statusLink("https://contoh.test", "RB-2627-0001", "A1".repeat(16)), hash = new URL(link).hash.slice(1);
    expect(linkSchema.parse({ link: hash }).link).toBe(`RB-2627-0001.${"A1".repeat(16)}`);
    expect(linkSchema.safeParse({ link: hash.slice(0, -1) }).success).toBe(false);
    const base = { name: "Uji", code: "RB-2627-0001", total: 5000, review: "DISETUJUI", payment: "BELUM_DIBAYAR", reason: null, paidOn: null, link };
    expect(newsMessage({ ...base, payment: "DIBAYAR", paidOn: "2026-12-22" })).toContain("sudah dibayar pada 22 Des 2026");
    const langsung = newsMessage({ ...base, code: "PL-2627-0001", payment: "DIBAYAR", paidOn: "2026-12-22" });
    expect(langsung).toContain("pembelian langsung PL-2627-0001");
    expect(langsung).not.toContain("rekening");
    expect(linkSchema.safeParse({ link: `PL-2627-0001.${"A1".repeat(16)}` }).success).toBe(true);
    expect(newsMessage({ ...base, review: "PERLU_REVISI", reason: "Nota buram." })).toContain("Nota buram.");
    for (const m of [newsMessage(base), newsMessage({ ...base, review: "DITOLAK", reason: "Ganda" })]) expect(m.endsWith(link)).toBe(true);
  });
  it("cari status butuh kode dan nomor WA", () => expect(lookupSchema.parse({ code: "rb-2627-0001", wa: "0812 0000 0000" })).toEqual({ code: "RB-2627-0001", wa: "6281200000000" }));
});
describe("CSV", () => {
  it("menetralkan formula dan kutip", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(" +62")).toBe(`"' +62"`);
    expect(csvCell(-5)).toBe("-5");
  });
  it("membaca pemisah, kutip, tanggal, dan nominal Indonesia", () => {
    expect(parseCsv('\uFEFFa;b\r\n"x;1";"kata ""k"""\n')).toEqual([["a", "b"], ["x;1", 'kata "k"']]);
    expect(parseDate("05/01/2026")).toBe("2026-01-05");
    expect(parseDate("31/02/2026")).toBeNull();
    expect([parseAmount("1.250.000,00"), parseAmount("1,250,000.00"), parseAmount("1.250"), parseAmount("-5000"), parseAmount("10,50"), parseAmount("-")]).toEqual([1_250_000, 1_250_000, 1250, -5000, null, null]);
  });
  it("memetakan debit kredit dan melaporkan baris yang tidak jelas", () => {
    const [h, ...rows] = parseCsv("Tanggal,Keterangan,Debit,Kredit\n01/03/2026,TRF,5.000,\n02/03/2026,MASUK,0,7.000\n03/03/2026,ANEH,1,1\nx,y,1,");
    const { ok, bad } = mapRows(rows, guessMapping(h!));
    expect(ok.map((r) => [r.direction, r.amount])).toEqual([["KELUAR", 5000], ["MASUK", 7000]]);
    expect(bad.map((b) => b.line)).toEqual([4, 5]);
  });
  it("tidak menebak arah uang dari satu kolom nominal tanpa penanda", () => {
    const m = guessMapping(["Tanggal", "Keterangan", "Jumlah"]);
    expect(mapRows([["01/03/2026", "a", "5000"], ["01/03/2026", "b", "5000 DB"], ["01/03/2026", "c", "5000 CR"]], m)).toMatchObject({ ok: [{ direction: "KELUAR" }, { direction: "MASUK" }], bad: [{ line: 2 }] });
  });
});
