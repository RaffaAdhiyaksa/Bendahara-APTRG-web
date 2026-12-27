import { describe, expect, it } from "vitest";
import { budgetForecast, compareNota, memberPush, staffPush } from "@/lib/domain";
import { pushSchema, readingSchema } from "@/lib/schema";
import { type Entry, recap } from "@/server/report";

describe("perkiraan anggaran", () => {
  const pace = { id: "fw", first_on: "2026-11-01", recent: 600_000, n: 6 };
  it("menghitung tanggal habis dari laju 60 hari terakhir", () => {
    // 600.000 dalam 57 hari, sisa 800.000: 76 hari lagi.
    expect(budgetForecast(800_000, pace, "2026-12-27")).toEqual({ date: "2027-03-13", days: 76, label: "pertengahan Maret 2027" });
    expect(budgetForecast(50_000, pace, "2026-12-01")?.label).toBe("awal Desember");
  });
  it("diam bila datanya belum cukup atau hasilnya tidak berguna", () => {
    expect(budgetForecast(800_000, undefined, "2026-12-27")).toBeNull();
    expect(budgetForecast(800_000, { ...pace, first_on: "2026-12-01" }, "2026-12-27")).toBeNull();
    expect(budgetForecast(800_000, { ...pace, n: 2 }, "2026-12-27")).toBeNull();
    expect(budgetForecast(0, pace, "2026-12-27")).toBeNull();
    expect(budgetForecast(800_000, { ...pace, recent: 0 }, "2026-12-27")).toBeNull();
    expect(budgetForecast(90_000_000, pace, "2026-12-27")).toBeNull();
  });
});

describe("hasil baca nota", () => {
  const item = { name: " Baut   M3 ", qty: 2.5, unit: "", unit_price: 1000, subtotal: 2500 };
  const read = (x: object) => readingSchema.parse({ readable: true, date: "2026-01-05", total: 2500, items: [item], ...x });
  it("merapikan barang dan menjaga totalnya tetap pas", () => {
    expect(read({}).items).toEqual([{ name: "Baut M3", qty: "2,5", unit: "pcs", unit_price: 1000 }]);
    expect(read({ items: [{ ...item, qty: 3, unit: "botol", unit_price: 8333, subtotal: 25_000 }] }).items).toEqual([{ name: "Baut M3 (3 botol)", qty: "1", unit: "paket", unit_price: 25_000 }]);
  });
  it("membuang yang tidak masuk akal", () => {
    expect(read({ items: [{ ...item, subtotal: -500 }, { ...item, name: " " }, { ...item, subtotal: 9e15, unit_price: 1 }] }).items).toEqual([]);
    expect(read({ date: "2099-01-01" }).date).toBeNull(); expect(read({ date: "05/01/2026" }).date).toBeNull(); expect(read({ total: -1 }).total).toBeNull();
    expect(read({ items: Array(80).fill(item) }).items).toHaveLength(50);
    expect(read({ readable: false })).toEqual({ readable: false, date: null, total: null, items: [] });
    expect(read({ total: null, items: [] }).readable).toBe(false);
  });
  it("menjumlah total beberapa nota dan hanya menyebut tanggal yang berbeda", () => {
    const a = read({}), b = read({ total: null, date: null }), claim = { total: 2500, purchase_date: "2026-01-05" };
    expect(compareNota([a, b], claim)).toEqual({ total: 2500, dates: [] });
    expect(compareNota([a, a], { ...claim, purchase_date: "2026-01-06" })).toEqual({ total: 5000, dates: ["2026-01-05"] });
    expect(compareNota([b], claim).total).toBeNull();
  });
});

describe("notifikasi", () => {
  const t = { code: "RB-2627-0001", buyer_name: "Contoh", purpose: "Baut", total: 50_000, review_status: "MENUNGGU", payment_status: "BELUM_DIBAYAR" };
  it("setiap keadaan mengabari pihak yang tepat", () => {
    expect(staffPush(t)?.title).toContain("Perlu ditinjau"); expect(memberPush(t)).toBeNull();
    expect(staffPush({ ...t, review_status: "DISETUJUI" })?.title).toContain("Siap dibayar"); expect(memberPush({ ...t, review_status: "DISETUJUI" })?.title).toContain("disetujui");
    expect(staffPush({ ...t, review_status: "DISETUJUI", payment_status: "DIBAYAR" })).toBeNull(); expect(memberPush({ ...t, review_status: "DISETUJUI", payment_status: "DIBAYAR" })?.title).toContain("sudah dibayar");
    expect(staffPush({ ...t, review_status: "PERLU_REVISI" })).toBeNull(); expect(memberPush({ ...t, review_status: "PERLU_REVISI" })?.title).toContain("perlu diperbaiki");
  });
  it("server hanya mengirim ke layanan notifikasi resmi", () => {
    const ok = (endpoint: string) => pushSchema.safeParse({ active: false, endpoint }).success;
    for (const u of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-sg2p.notify.windows.com/w/?token=abc"]) expect(ok(u), u).toBe(true);
    for (const u of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com.jahat.test/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://jahat.test/web.push.apple.com"]) expect(ok(u), u).toBe(false);
  });
});

describe("rekap LPJ", () => {
  const e = (id: string, category: string, amount: number, occurred_on: string, tx?: string, reverses_id: string | null = null): Entry => ({
    id, category, amount, occurred_on, created_at: `${occurred_on}T00:00:00Z`, reverses_id, reason: null, incomes: category === "PEMASUKAN" ? { source: "Iuran", reference: null } : null,
    payments: tx ? { reference: null, proof_file_id: null, transactions: { id: tx, code: tx, buyer_name: "x", purpose: "y" } } : null, ledger_allocations: tx ? [{ team_id: "fw", amount }] : [],
  });
  const buku = [e("0", "SALDO_AWAL", 1000, "2026-12-20"), e("1", "PEMASUKAN", 500, "2026-11-05"), e("2", "REIMBURSE", -200, "2026-11-10", "A"), e("3", "LANGSUNG", -100, "2026-12-02", "B"), e("4", "REIMBURSE", -70, "2026-12-03", "C"), e("5", "REIMBURSE", 70, "2026-12-04", "C", "4")];
  it("setiap rentang selalu seimbang dan pembayaran yang dibalik penuh tidak dilaporkan", () => {
    const semua = recap(buku, undefined, undefined);
    expect(semua.cash).toEqual({ before: 1000, income: 500, reimburse: 200, direct: 100, after: 1200 }); expect(semua.voided).toBe(1); expect(semua.teams.get("fw")).toBe(300);
    expect(semua.spends.map((s) => s.code)).toEqual(["A", "B"]);
    const des = recap(buku, "2026-12-01", "2026-12-31");
    expect(des.cash).toEqual({ before: 1300, income: 0, reimburse: 0, direct: 100, after: 1200 });
    expect(recap(buku, undefined, "2026-11-30").cash.after).toBe(1300);
    for (const r of [semua, des]) expect(r.cash.before + r.cash.income - r.cash.reimburse - r.cash.direct).toBe(r.cash.after);
  });
});
