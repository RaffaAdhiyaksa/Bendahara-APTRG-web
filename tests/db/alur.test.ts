import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, claim, direct, file, pay, payload, pool, q, type Receipt, review, session, staff, submit, summary, today } from "./bantu";

let b1: { sub: string }, b1b: { sub: string }, b2: { sub: string };
beforeAll(async () => { b1 = await staff("B1", "b1-uji"); b1b = await staff("B1", "b1-kedua"); b2 = await staff("B2", "b2-uji"); });
afterAll(() => pool.end());

describe("contoh kas dari spesifikasi", () => {
  it("menjaga saldo kas dan saldo tersedia, termasuk setelah sinkronisasi ulang", async () => {
    await as(b2, "select public.set_opening_balance(1000000, 'Saldo awal uji')");
    const income = randomUUID();
    await as(b2, "select public.record_income($1)", [JSON.stringify({ id: income, amount: 200_000, received_on: await today(), source: "Iuran uji", reference: "", note: "" })]);
    expect((await summary(b2)).cash).toBe(1_000_000); // belum diverifikasi, belum masuk kas
    await as(b2, "select public.decide_income($1, 'VERIFIKASI')", [income]);
    await direct(b1, { total: 150_000 });
    const r = await submit(await payload({ total: 100_000, teams: ["fw", "rp", "vtol"] }));
    await review(b2, r.id);
    expect(await summary(b2)).toMatchObject({ cash: 1_050_000, available: 950_000, owed: 100_000, direct: 150_000, reimburse: 0 });
    await claim(b1, r.id);
    expect(await pay(b1, r.id, 100_000)).toBe("TERKONFIRMASI");
    const after = await summary(b2);
    expect(after).toMatchObject({ cash: 950_000, available: 950_000, reimburse: 100_000 });
    expect(after.teams.filter((t) => ["fw", "rp", "vtol"].includes(t.id)).map((t) => t.spent).sort((a, b) => a - b)).toEqual([33_333, 33_333, 33_334 + 150_000]);
    await as(b2, "select public.retry_jobs()");
    const jobs = await q<{ id: string; revision: number }>("select * from public.claim_jobs(100)");
    for (const j of jobs) await q("select public.finish_job($1, $2, null)", [j.id, j.revision]);
    expect(await summary(b2)).toEqual(after);
  });
});

describe("tenggat WIB", () => {
  it.each([
    ["2026-01-15T16:59:59Z", false], // 15 Januari 23.59 WIB
    ["2026-01-15T17:00:00Z", true], // 16 Januari 00.00 WIB
  ])("beli 10 Januari, dikirim %s", async (now, late) => {
    const p = await payload({ date: "2026-01-10", late_reason: "Nota baru diterima" });
    await q("update public.upload_sessions set expires_at = 'infinity' where id = $1", [p.upload_session_id]);
    expect((await submit(p, now)).is_late).toBe(late);
  });
  it("menolak keterlambatan tanpa alasan dan tanggal masa depan", async () => {
    await expect(submit(await payload({ date: "2026-01-10" }))).rejects.toThrow("TERLAMBAT|");
    await expect(submit(await payload({ date: "2999-01-01" }))).rejects.toThrow("TANGGAL_DEPAN|");
  });
});

describe("pembagian dan total", () => {
  it.each([[1, 1], [2, 2], [3, 3], [100_000, 3], [100_001, 2], [7, 3], [1_000_003, 5]])("Rp%i untuk %i tim jumlahnya tetap", async (total, n) => {
    const r = await submit(await payload({ total, teams: ["vtol", "fw", "rp", "lela", "magang"].slice(0, n) }));
    const a = await q<{ team_id: string; amount: number }>("select team_id, amount from public.transaction_allocations where transaction_id = $1 order by position", [r.id]);
    expect(a.reduce((s, x) => s + x.amount, 0)).toBe(total);
    expect(a.map((x) => x.team_id)).toEqual([...a.map((x) => x.team_id)].sort());
    expect(Math.max(...a.map((x) => x.amount)) - Math.min(...a.map((x) => x.amount))).toBeLessThanOrEqual(1);
    if (total === 100_000) expect(a.map((x) => x.amount)).toEqual([33_334, 33_333, 33_333]);
  });
  it("menolak tim ganda, tim tak dikenal, dan total yang tidak cukup dibagi", async () => {
    await expect(submit(await payload({ total: 3, teams: ["fw", "rp", "vtol", "lela"] }))).rejects.toThrow("ISIAN_TIDAK_SAH|");
    for (const teams of [["fw", "fw"], ["bukan-tim"], []]) await expect(submit(await payload({ teams }))).rejects.toThrow("ISIAN_TIDAK_SAH|");
  });
  it("mengabaikan total kiriman klien dan menolak data yang tidak seimbang", async () => {
    const r = await submit({ ...(await payload({ total: 5_000 })), total: 1 });
    expect(r.total).toBe(5_000);
    await expect(q("update public.transactions set total = 1 where id = $1", [r.id])).rejects.toThrow("TOTAL_TIDAK_SEIMBANG");
  });
});

describe("idempotensi dan kepemilikan berkas", () => {
  it("lima kiriman bersamaan menghasilkan satu pengajuan", async () => {
    const p = await payload();
    const all = await Promise.all(Array.from({ length: 5 }, () => submit(p)));
    expect(new Set(all.map((r) => r.code)).size).toBe(1);
    expect(await q("select 1 from public.transactions where buyer_name = $1", [p.buyer_name])).toHaveLength(1);
    await expect(submit({ ...p, payload_hash: "lain" })).rejects.toThrow("IDEMPOTENSI_BEDA|");
  });
  it("menolak nota dari sesi lain dan berkas yang sudah dipakai", async () => {
    const a = await payload(), b = await payload();
    await expect(submit({ ...a, items: b.items })).rejects.toThrow("BERKAS_TIDAK_SAH|");
    await submit(a);
    await expect(submit({ ...a, idempotency_key: randomUUID(), tracking_hash: randomUUID() })).rejects.toThrow("BERKAS_TIDAK_SAH|");
  });
  it("menyimpan pengajuan dan outbox bersama, atau tidak sama sekali", async () => {
    const r = await submit(await payload());
    expect(await q("select kind from public.outbox where entity_id = $1", [r.id])).toEqual([{ kind: "TRANSAKSI" }]);
    const bad = await payload();
    await expect(submit({ ...bad, acc_file_id: randomUUID() })).rejects.toThrow();
    expect(await q("select 1 from public.transactions where buyer_name = $1", [bad.buyer_name])).toHaveLength(0);
  });
});

describe("izin", () => {
  it("anon dan akun tanpa profil tidak bisa membaca atau mengubah apa pun", async () => {
    const r = await submit(await payload());
    for (const sql of ["select count(*) from public.transactions", "select public.submit_guest('{}')", "select public.dashboard_summary()", "select public.track_status('a', 'b')", "update public.transactions set review_status = 'DISETUJUI'"]) {
      await expect(as({ role: "anon" }, sql)).rejects.toThrow(/permission denied/);
    }
    const stranger = { sub: randomUUID() };
    expect(await as<number>(stranger, "select count(*) from public.transactions")).toBe(0);
    await expect(review(stranger, r.id)).rejects.toThrow("TIDAK_BERWENANG|");
  });
  it("bendahara tidak bisa menulis langsung ke tabel atau membaca rahasia", async () => {
    for (const sql of ["update public.transactions set total = 1", "insert into public.ledger_entries default values", "select account_cipher from public.transaction_secrets", "select refresh_cipher from public.google_connection", "select token_hash from public.upload_sessions"]) {
      await expect(as(b2, sql)).rejects.toThrow(/permission denied/);
    }
  });
  it("peran lihat saja membaca semua, tapi setiap tindakan ditolak dan tidak bisa diberi hak", async () => {
    const lihat = await staff("LIHAT", "lihat-uji"), r = await submit(await payload());
    await expect(summary(lihat)).resolves.toBeTruthy();
    expect(await as(lihat, "select public.storage_usage()")).toMatchObject({ files: expect.any(Number), bytes: expect.any(Number) });
    await q("insert into storage.objects (bucket_id, name, metadata, created_at) values ('bukti', 'tak-tercatat', '{\"size\": 2048}', now() - interval '2 days'), ('bukti', 'baru', '{\"size\": 1024}', now()), ('lain', 'x', '{\"size\": 9}', now() - interval '2 days')");
    expect(await as(lihat, "select public.storage_usage()")).toEqual({ files: 2, bytes: 3072 });
    expect(await q("select * from public.stray_objects() s")).toEqual([{ s: "tak-tercatat" }]);
    await expect(as({ sub: randomUUID() }, "select public.storage_usage()")).rejects.toThrow("TIDAK_BERWENANG|");
    expect(await as(lihat, "select public.get_transaction($1)", [r.id])).toMatchObject({ code: r.code });
    // Semua fungsi yang boleh dipanggil akun login, kecuali yang hanya membaca. Fungsi baru otomatis ikut diuji.
    const fns = await q<{ name: string; args: number }>(`select p.proname as name, p.pronargs::int as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('dashboard_summary', 'list_transactions', 'get_transaction', 'transaction_checks', 'storage_usage', 'budget_pace')`);
    expect(fns.length).toBeGreaterThan(20);
    for (const f of fns) await expect(as(lihat, `select public.${f.name}(${Array(f.args).fill("null").join(", ")})`), f.name).rejects.toThrow("TIDAK_BERWENANG|");
    await expect(as(lihat, "update public.transactions set review_status = 'DISETUJUI' where id = $1", [r.id])).rejects.toThrow(/permission denied/);
    await expect(as(lihat, "select account_cipher from public.transaction_secrets")).rejects.toThrow(/permission denied/);
    await expect(as(b2, "select public.set_role_permission('LIHAT', 'tinjau', true)")).rejects.toThrow();
    await expect(q("insert into public.role_permissions values ('LIHAT', 'bayar')")).rejects.toThrow(/check/);
  });
  it("memisahkan hak B1 dan B2", async () => {
    const r = await submit(await payload());
    await expect(review(b1, r.id)).rejects.toThrow("TIDAK_BERWENANG|");
    await review(b2, r.id);
    await expect(claim(b2, r.id)).rejects.toThrow("TIDAK_BERWENANG|");
    await expect(as(b1, "select public.set_opening_balance(1, 'coba-coba')")).rejects.toThrow("TIDAK_BERWENANG|");
  });
  it("buku kas dan audit tidak bisa diubah, bahkan oleh server", async () => {
    await expect(as({ role: "service_role" }, "delete from public.ledger_entries")).rejects.toThrow(/permission denied/);
    await expect(q("update public.ledger_entries set amount = 1")).rejects.toThrow("TIDAK_BOLEH_DIUBAH");
    await expect(q("delete from public.audit_log")).rejects.toThrow("TIDAK_BOLEH_DIUBAH");
  });
  it("tindakan sensitif menuntut aal2 begitu akun punya MFA", async () => {
    const x = await staff("B2", "b2-mfa");
    await q("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [x.sub]);
    const call = "select public.set_role_permission('B1', 'catat', true)";
    await expect(as(x, call)).rejects.toThrow("BUTUH_MFA|");
    await as({ ...x, aal: "aal2" }, call);
  });
});

describe("pelacakan dan revisi", () => {
  it("token salah tidak membocorkan apa pun, token benar hanya memberi ringkasan", async () => {
    const p = await payload();
    const r = await submit(p);
    expect(await as({ role: "service_role" }, "select public.track_status($1, 'salah')", [r.code])).toBeNull();
    const s = await as<Record<string, unknown>>({ role: "service_role" }, "select public.track_status($1, $2)", [r.code, p.tracking_hash]);
    expect(Object.keys(s).sort()).toEqual(["code", "is_late", "paid_on", "payment_status", "purpose", "reason", "review_status", "submitted_at", "total", "updated_at"]);
  });
  it("kode dan nomor WA hanya memberi status, perangkat hanya melihat miliknya", async () => {
    const srv = { role: "service_role" } as const, [p, p2] = [await payload(), await payload()], [r, r2] = [await submit(p), await submit(p2)];
    expect(await as(srv, "select public.track_by_wa($1, '6281299999999')", [r.code])).toBeNull();
    expect(Object.keys(await as<object>(srv, "select public.track_by_wa($1, '6281200000000')", [r.code]))).not.toContain("purpose");
    const list = await as<{ code: string }[]>(srv, "select public.track_many($1)", [JSON.stringify([{ code: r2.code, hash: p2.tracking_hash }, { code: r.code, hash: "salah" }])]);
    expect(list.map((x) => x.code)).toEqual([r2.code]);
    expect(await as(srv, "select public.guest_profile($1, 'salah')", [r.code])).toBeNull();
    for (const fn of ["track_many('[]')", "track_by_wa('a', 'b')", "guest_profile('a', 'b')", "withdraw_guest('a', 'b')"]) for (const who of [{ role: "anon" } as const, b2]) await expect(as(who, `select public.${fn}`)).rejects.toThrow("permission denied");
  });
  it("pemohon bisa membatalkan selama belum diputuskan", async () => {
    const srv = { role: "service_role" } as const, p = await payload(), r = await submit(p);
    const cancel = (hash: string) => as(srv, "select public.withdraw_guest($1, $2)", [r.code, hash]);
    await expect(cancel("salah")).rejects.toThrow("TIDAK_DITEMUKAN|");
    await cancel(p.tracking_hash);
    await expect(review(b2, r.id)).rejects.toThrow("STATUS_BERUBAH|");
    const p2 = await payload(), r2 = await submit(p2);
    await review(b2, r2.id);
    await expect(as(srv, "select public.withdraw_guest($1, $2)", [r2.code, p2.tracking_hash])).rejects.toThrow("STATUS_BERUBAH|");
  });
  it("nota yang sama di pengajuan lain menahan persetujuan sampai ada alasan", async () => {
    const [p, p2] = [await payload(), await payload()], sama = randomUUID();
    await q("update public.files set sha256 = $1 where id = any($2)", [sama, [p.items[0]!.receipt_file_id, p2.items[0]!.receipt_file_id]]);
    const [r, r2] = [await submit(p), await submit(p2)];
    expect(await as(b2, "select public.transaction_checks($1)", [r2.id])).toMatchObject({ receipts: [{ code: r.code }] });
    await expect(review(b2, r2.id)).rejects.toThrow("NOTA_GANDA|");
    await review(b2, r2.id, "SETUJUI", "Satu nota untuk dua pembeli");
    await expect(as({ role: "anon" }, "select public.transaction_checks($1)", [r.id])).rejects.toThrow("permission denied");
  });
  it("menandai tim yang anggarannya bakal terlampaui", async () => {
    await as(b2, "select public.set_budget('magang', 10000, 'Anggaran uji kecil')");
    const r = await submit(await payload({ total: 25_000, teams: ["magang"] }));
    const c = await as<{ over_budget: { over: number }[] }>(b2, "select public.transaction_checks($1)", [r.id]);
    expect(c.over_budget[0]!.over).toBeGreaterThanOrEqual(15_000);
  });
  it("revisi menyimpan versi lama, menghitung ulang alokasi, dan tidak mengulang tenggat", async () => {
    const p = await payload({ date: "2026-01-10", teams: ["fw", "rp"] });
    await q("update public.upload_sessions set expires_at = 'infinity' where id = $1", [p.upload_session_id]);
    const r = await submit(p, "2026-01-15T10:00:00Z");
    const open = () => as<{ files: { id: string }[] }>({ role: "service_role" }, "select public.open_revision($1, $2, $3)", [r.code, p.tracking_hash, randomUUID()]);
    await expect(open()).rejects.toThrow("BUKAN_REVISI|");
    await expect(review(b2, r.id, "MINTA_REVISI", "")).rejects.toThrow("ALASAN_WAJIB|");
    await review(b2, r.id, "MINTA_REVISI", "Nota buram, foto ulang");
    expect((await open()).files).toHaveLength(2);
    const [s] = await q<{ id: string }>("select id from public.upload_sessions where transaction_id = $1", [r.id]);
    const next = { ...p, upload_session_id: s!.id, idempotency_key: randomUUID(), items: [{ ...p.items[0]!, unit_price: 90_001 }], recipient: { bank: "Bank Uji", name: "Nama Uji" } };
    const revise = () => as<Receipt>({ role: "service_role" }, "select public.revise_guest($1)", [JSON.stringify(next)]);
    const other = { ...next, recipient: { bank: "Bank Lain", name: "Nama Uji" } };
    await expect(as({ role: "service_role" }, "select public.revise_guest($1)", [JSON.stringify(other)])).rejects.toThrow("REKENING_WAJIB|");
    expect(await revise()).toMatchObject({ version: 2, total: 90_001, is_late: false, review_status: "MENUNGGU" });
    expect((await revise()).version).toBe(2); // retry setelah timeout
    expect(await q("select version from public.transaction_versions where transaction_id = $1 order by 1", [r.id])).toEqual([{ version: 1 }, { version: 2 }]);
    expect(await q("select sum(amount)::bigint n from public.transaction_allocations where transaction_id = $1 and version = 2", [r.id])).toEqual([{ n: 90_001 }]);
    expect(await q("select account_cipher c from public.transaction_secrets where transaction_id = $1", [r.id])).toEqual([{ c: "v1.sandi" }]);
    await expect(review(b2, r.id, "SETUJUI", null, 1)).rejects.toThrow("STATUS_BERUBAH|"); // menyetujui versi lama
    await review(b2, r.id, "SETUJUI", null, 2);
  });
});

describe("pembayaran", () => {
  const approved = async (total = 50_000) => { const r = await submit(await payload({ total })); await review(b2, r.id); return r; };

  it("dua B1 bersamaan: hanya satu yang mendapat pembayaran", async () => {
    const r = await approved();
    const res = await Promise.allSettled([claim(b1, r.id), claim(b1b, r.id)]);
    expect(res.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((res.find((x) => x.status === "rejected") as PromiseRejectedResult).reason)).toContain("SEDANG_DIPROSES|");
  });
  it("mencatat bukti dua kali tidak mengurangi kas dua kali", async () => {
    const r = await approved();
    await claim(b1, r.id);
    const before = (await summary(b1)).cash, key = randomUUID();
    const res = await Promise.all([pay(b1, r.id, 50_000, "TRFSAMA01", key), pay(b1, r.id, 50_000, "TRFSAMA01", key)]);
    expect(res).toEqual(["TERKONFIRMASI", "TERKONFIRMASI"]);
    expect((await summary(b1)).cash).toBe(before - 50_000);
    await expect(claim(b1, r.id)).rejects.toThrow("STATUS_BERUBAH|");
  });
  it("selisih nominal masuk rekonsiliasi tanpa menyentuh kas dan memblokir bayar ulang", async () => {
    const r = await approved();
    await claim(b1, r.id);
    const before = await summary(b1);
    expect(await pay(b1, r.id, 45_000)).toBe("PERLU_REKONSILIASI");
    expect(await summary(b1)).toMatchObject({ cash: before.cash, owed: before.owed });
    await expect(claim(b1b, r.id)).rejects.toThrow("STATUS_BERUBAH|");
    const [p] = await q<{ id: string; issues: string[] }>("select id, issues from public.payments where transaction_id = $1", [r.id]);
    expect(p!.issues).toEqual(["NOMINAL_BEDA"]);
    await expect(as(b1, "select public.resolve_payment($1, 'TERIMA', 'Salah ketik', 50000)", [p!.id])).rejects.toThrow("TIDAK_BERWENANG|");
    await as(b2, "select public.resolve_payment($1, 'TERIMA', 'Salah ketik nominal', 50000)", [p!.id]);
    expect((await summary(b1)).cash).toBe(before.cash - 50_000);
  });
  it("referensi yang sudah dipakai ditandai, lalu bisa dibatalkan dan dibayar ulang", async () => {
    const a = await approved(), b = await approved();
    await claim(b1, a.id); await claim(b1, b.id);
    await pay(b1, a.id, 50_000, "TRF-GANDA-9");
    expect(await pay(b1, b.id, 50_000, "trf ganda 9")).toBe("PERLU_REKONSILIASI");
    await as(b2, "select public.resolve_payment(id, 'BATALKAN', 'Bukti tertukar') from public.payments where transaction_id = $1", [b.id]);
    await claim(b1, b.id);
    expect(await pay(b1, b.id, 50_000)).toBe("TERKONFIRMASI");
  });
  it("jurnal pembalik mengembalikan kas dan porsi tim, dan hanya bisa sekali", async () => {
    const r = await approved(100_000);
    await claim(b1, r.id);
    const before = await summary(b2);
    await pay(b1, r.id, 100_000);
    const reverse = () => as(b2, "select public.reverse_payment(id, 'Transfer ditolak bank', true) from public.payments where transaction_id = $1", [r.id]);
    await reverse();
    expect(await summary(b2)).toEqual(before.owed ? { ...before, queue: expect.anything(), purposes: expect.anything() } : before);
    await expect(reverse()).rejects.toThrow("STATUS_BERUBAH|");
    await claim(b1, r.id);
    expect(await pay(b1, r.id, 100_000)).toBe("TERKONFIRMASI");
  });
  it("rekening hanya terbuka bagi yang memproses, dan aksesnya tercatat", async () => {
    const r = await approved();
    const see = (w: { sub: string }) => as<string>(w, "select public.reveal_account($1)", [r.id]);
    await expect(see(b1)).rejects.toThrow("TIDAK_BERWENANG|");
    await claim(b1, r.id);
    expect(await see(b1)).toBe("v1.sandi");
    await expect(see(b1b)).rejects.toThrow("TIDAK_BERWENANG|");
    await expect(see(b2)).rejects.toThrow("TIDAK_BERWENANG|");
    expect(await q("select action from public.audit_log where entity_id = $1 and action = 'LIHAT_REKENING'", [r.id])).toHaveLength(1);
  });
  it("mode form B1 nonaktif secara bawaan, dan penerima yang berbeda ditandai", async () => {
    const r = await approved();
    await expect(as(b1, "select public.claim_payment($1, 'FORM_B1')", [r.id])).rejects.toThrow("MODE_NONAKTIF|");
    await q("update public.settings set form_b1_enabled = true");
    await as(b1, "select public.claim_payment($1, 'FORM_B1')", [r.id]);
    const row = { code: r.code, name: "Orang Lain", amount: 50_000, paid_on: await today(), proof_url: "https://drive.google.com/open?id=uji", note: "", reference: "", idempotency_key: "form:1" };
    const ingest = () => as<string>(b1, "select public.ingest_form_payment($1)", [JSON.stringify(row)]);
    expect(await ingest()).toBe("PERLU_REKONSILIASI");
    expect(await ingest()).toBe("SUDAH_DIBACA");
    await q("update public.settings set form_b1_enabled = false");
  });
  it("catatan bendahara yang serupa harus diberi alasan", async () => {
    const date = await today();
    await submit(await payload({ total: 77_700, buyer: "Rangga Uji", date }));
    await expect(direct(b1, { total: 77_700, buyer: "Rangga Uji", date })).rejects.toThrow("MUNGKIN_GANDA|");
  });
});

describe("pembelian langsung yang diajukan anggota", () => {
  const ask = async (total = 40_000) => { const p = { ...(await payload({ total })), kind: "LANGSUNG" }; return { p, r: await submit(p) }; };
  const row = async (id: string) => (await q<{ review_status: string; payment_status: string; recipient_bank: string | null; is_late: boolean }>("select review_status, payment_status, recipient_bank, is_late from public.transactions where id = $1", [id]))[0]!;

  it("ditinjau dulu, tanpa rekening, dan kas baru berkurang setelah bukti bayar dicatat", async () => {
    const before = await summary(b1), { r } = await ask();
    expect(r.code).toMatch(/^PL-/);
    expect(await row(r.id)).toMatchObject({ review_status: "MENUNGGU", payment_status: "BELUM_DIBAYAR", recipient_bank: null });
    expect(await q("select account_cipher c from public.transaction_secrets where transaction_id = $1", [r.id])).toEqual([{ c: null }]);
    await expect(claim(b1, r.id)).rejects.toThrow("STATUS_BERUBAH|");
    await review(b2, r.id);
    expect(await summary(b1)).toMatchObject({ cash: before.cash, owed: before.owed + 40_000 });
    await claim(b1, r.id);
    await expect(as(b1, "select public.reveal_account($1)", [r.id])).rejects.toThrow("TIDAK_BERWENANG|");
    expect(await pay(b1, r.id, 40_000, null)).toBe("TERKONFIRMASI"); // tunai atau QRIS boleh tanpa referensi
    expect(await summary(b1)).toMatchObject({ cash: before.cash - 40_000, owed: before.owed, direct: before.direct + 40_000, reimburse: before.reimburse });
    await as(b2, "select public.reverse_payment(id, 'Salah catat', true) from public.payments where transaction_id = $1", [r.id]);
    expect((await row(r.id)).payment_status).toBe("BELUM_DIBAYAR");
  });
  it("tidak kena batas 5 hari, ACC kapten tetap wajib, dan jenis asing ditolak", async () => {
    const p = { ...(await payload({ date: "2026-01-10" })), kind: "LANGSUNG" };
    expect((await submit(p)).is_late).toBe(false);
    await expect(submit({ ...(await payload()), kind: "LANGSUNG", acc_file_id: null })).rejects.toThrow("ISIAN_TIDAK_SAH|");
    await expect(submit({ ...(await payload()), kind: "LAIN" })).rejects.toThrow("ISIAN_TIDAK_SAH|");
  });
  it("bisa direvisi pemiliknya tanpa menambah rekening atau mengubah jenisnya", async () => {
    const { p, r } = await ask();
    await review(b2, r.id, "MINTA_REVISI", "Nota kurang jelas");
    await as({ role: "service_role" }, "select public.open_revision($1, $2, $3)", [r.code, p.tracking_hash, randomUUID()]);
    const [s] = await q<{ id: string }>("select id from public.upload_sessions where transaction_id = $1", [r.id]);
    const next = { ...p, kind: "REIMBURSE", purchase_date: "2026-01-10", upload_session_id: s!.id, idempotency_key: randomUUID() };
    expect(await as({ role: "service_role" }, "select public.revise_guest($1)", [JSON.stringify(next)])).toMatchObject({ kind: "LANGSUNG", version: 2, is_late: false, review_status: "MENUNGGU" });
    expect((await row(r.id)).recipient_bank).toBeNull();
  });
  it("status bisa dicari dengan nomor WA, tapi catatan bendahara sendiri tidak", async () => {
    const { r } = await ask(), own = await direct(b1, { total: 41_300 });
    const find = (code: string) => as({ role: "service_role" }, "select public.track_by_wa($1, '6281200000000')", [code]);
    expect(await find(r.code)).toMatchObject({ code: r.code, review_status: "MENUNGGU" });
    expect(await find(own.code)).toBeNull();
    await expect(review(b2, own.id, "TOLAK", "Tidak boleh ditinjau")).rejects.toThrow("STATUS_BERUBAH|");
  });
});

describe("mutasi bank", () => {
  const row = (o: object) => ({ occurred_on: "2026-03-01", direction: "KELUAR", amount: 1234, description: "TRF UJI", reference: "", ...o });
  const load = (rows: object[]) => as<{ inserted: number; duplicates: number; matched: number }>(b2, "select public.import_mutations('uji.csv', $1)", [JSON.stringify(rows)]);
  it("impor ulang tidak menggandakan, tapi dua baris identik di satu file tetap dua", async () => {
    const rows = [row({}), row({}), row({ amount: 99 })];
    expect(await load(rows)).toMatchObject({ inserted: 3, duplicates: 0 });
    expect(await load(rows)).toMatchObject({ inserted: 0, duplicates: 3 });
  });
  it("mutasi yang cocok hanya jadi bukti, yang ambigu ditahan, kas tidak berubah", async () => {
    const t = await direct(b1, { total: 61_000 });
    const [p] = await q<{ reference: string; d: string }>("select reference, paid_on::text d from public.payments where transaction_id = $1", [t.id]);
    const before = await summary(b2);
    expect(await load([row({ amount: 61_000, occurred_on: p!.d, description: `TRANSFER ${p!.reference}` })])).toMatchObject({ matched: 1 });
    await direct(b1, { total: 62_000 });
    expect(await load([row({ amount: 62_000, occurred_on: p!.d, description: "tanpa referensi" })])).toMatchObject({ matched: 0 });
    expect(await q("select status from public.bank_mutations where amount = 62000")).toEqual([{ status: "AMBIGU" }]);
    expect((await summary(b2)).cash).toBe(before.cash - 62_000); // hanya dari transaksi langsungnya
  });
});

describe("outbox", () => {
  it("gagal lalu dijadwalkan ulang, menyerah setelah batas, dan perubahan saat proses tidak hilang", async () => {
    const r = await submit(await payload());
    const job = async () => (await q<{ id: string; status: string; revision: number; attempts: number }>("select * from public.outbox where entity_id = $1", [r.id]))[0]!;
    await q("select public.claim_jobs(1000)");
    const j = await job();
    await q("update public.transactions set updated_at = now() where id = $1", [r.id]);
    await q("select public.finish_job($1, $2, null)", [j.id, j.revision]);
    expect((await job()).status).toBe("MENUNGGU");
    await q("update public.outbox set attempts = 8, status = 'DIKERJAKAN' where id = $1", [j.id]);
    await q("select public.finish_job($1, $2, 'Google sedang bermasalah')", [j.id, j.revision]);
    expect((await job()).status).toBe("GAGAL");
    expect(await q("select 1 from public.transactions where id = $1", [r.id])).toHaveLength(1);
  });
});

it("filter tim memakai porsinya saja", async () => {
  const r = await submit(await payload({ total: 100_000, teams: ["divisi-gcs", "magang", "umum"], buyer: "Porsi Uji" }));
  const l = await as<{ sum: number; rows: { amount: number; total: number }[] }>(b1, "select public.list_transactions($1)", [JSON.stringify({ team: "magang", q: r.code })]);
  expect(l).toMatchObject({ sum: 33_333, rows: [{ amount: 33_333, total: 100_000 }] });
  void session; void file;
});

describe("penyempurnaan 25 Desember", () => {
  const srv = { role: "service_role" } as const;
  const list = (p: object) => as<{ count: number; sum: number; void: number; paid: number; rows: { id: string }[] }>(b2, "select public.list_transactions($1)", [JSON.stringify(p)]);
  it("semua foto nota ikut dilampirkan walau tidak dipilih barang", async () => {
    const p = await payload(), extra = await file(p.upload_session_id, "NOTA");
    const r = await submit({ ...p, nota_file_ids: [p.items[0]!.receipt_file_id, extra] });
    expect(await q("select 1 from public.transaction_files tf join public.files f on f.id = tf.file_id where tf.transaction_id = $1 and f.kind = 'NOTA'", [r.id])).toHaveLength(2);
  });
  it("total riwayat tanpa yang ditolak, jumlah dibayar, pencarian barang, status tinjau, dan urutan berikutnya", async () => {
    const buyer = `Cari ${randomUUID().slice(0, 8)}`, r = [];
    for (const total of [10_000, 20_000, 40_000]) r.push(await submit(await payload({ total, buyer })));
    await review(b2, r[0]!.id, "TOLAK", "Bukan kebutuhan tim");
    await review(b2, r[1]!.id); await claim(b1, r[1]!.id); await pay(b1, r[1]!.id, 20_000);
    expect(await list({ q: buyer })).toMatchObject({ count: 3, sum: 60_000, void: 1, paid: 20_000 });
    expect((await list({ q: buyer, review: "DITOLAK" })).count).toBe(1);
    expect((await list({ q: "baut uji", purpose: "suku cadang" })).count).toBeGreaterThan(2);
    const queue = (await list({ queue: "tinjau", size: 5000 })).rows.map((x) => x.id), after = async (id: string) => (await list({ queue: "tinjau", after: id, size: 1 })).rows[0]!.id;
    for (const [i, id] of queue.entries()) expect(await after(id)).toBe(queue[(i + 1) % queue.length]);
  });
  it("tanpa sanksi tidak membawa nominal", async () => {
    const r = await submit(await payload({ date: "2026-01-10", late_reason: "Nota baru diterima" }));
    await as(b2, "select public.decide_late($1, 'TANPA_SANKSI', 5000, 'Sudah disepakati')", [r.id]);
    expect(await q("select amount from public.late_decisions where transaction_id = $1", [r.id])).toEqual([{ amount: null }]);
  });
  it("pengajuan yang menunggu revisi bisa langsung diputuskan, dan kiriman ulang revisi yang berubah ditolak", async () => {
    const r = await submit(await payload());
    await review(b2, r.id, "MINTA_REVISI", "Foto nota buram"); await review(b2, r.id);
    expect(await q("select review_status from public.transactions where id = $1", [r.id])).toEqual([{ review_status: "DISETUJUI" }]);
    const p = await payload(), r2 = await submit(p);
    await review(b2, r2.id, "MINTA_REVISI", "Jumlahnya salah");
    const [s] = await q<{ id: string }>("insert into public.upload_sessions (token_hash, transaction_id, expires_at) values ($1, $2, now() + interval '1 hour') returning id", [randomUUID(), r2.id]);
    const rev = { ...p, idempotency_key: randomUUID(), upload_session_id: s!.id, payload_hash: "a" }, send = (x: object) => as<{ version: number }>(srv, "select public.revise_guest($1)", [JSON.stringify(x)]);
    expect((await send(rev)).version).toBe(2);
    expect((await send(rev)).version).toBe(2);
    await expect(send({ ...rev, payload_hash: "b" })).rejects.toThrow("IDEMPOTENSI_BEDA|");
    expect(await as(srv, "select public.stored_submission($1)", [rev.idempotency_key])).toMatchObject({ code: r2.code, version: 2, item_count: 1 });
    expect(await as(b1, "select public.stored_submission($1)", [p.idempotency_key])).toBeNull();
  });
  it("tim baru tidak menimpa tim lama", async () => {
    const add = (name: string) => as(b2, "select public.save_team(null, $1, 50, true)", [name]);
    await add("F.W"); await add("U M U M"); await add("U-M-U-M");
    expect(await q("select id, name from public.teams where name in ('F.W', 'U M U M', 'U-M-U-M') order by name")).toEqual(expect.arrayContaining([{ id: "f-w", name: "F.W" }, { id: "u-m-u-m", name: "U M U M" }, { id: "u-m-u-m-2", name: "U-M-U-M" }]));
    await expect(add("F.W")).rejects.toThrow("ISIAN_TIDAK_SAH|");
  });
  it("anggaran diisi sekaligus, hanya yang berubah, dan butuh hak", async () => {
    const set = (who: { sub: string }, a: object) => as<number>(who, "select public.set_budgets($1, 'Rapat anggaran')", [JSON.stringify(a)]);
    expect(await set(b2, { lela: 111_000, vtol: 222_000, rp: null })).toBe(2);
    expect(await set(b2, { lela: 111_000, vtol: 333_000 })).toBe(1);
    await expect(set(b2, { lela: 111_000 })).rejects.toThrow("ISIAN_TIDAK_SAH|");
    await expect(set(b1, { lela: 1 })).rejects.toThrow("TIDAK_BERWENANG|");
  });
  it("pemasukan yang sudah terlihat langsung menambah kas satu kali", async () => {
    const before = await summary(b2), p = { id: randomUUID(), amount: 77_000, received_on: await today(), source: "Iuran uji", verify: true };
    for (let i = 0; i < 2; i++) await as(b2, "select public.record_income($1)", [JSON.stringify(p)]);
    expect((await summary(b2)).cash).toBe(before.cash + 77_000);
  });
  it("notifikasi hanya sampai ke yang perlu dan masih berhak", async () => {
    const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: "B".repeat(87), auth: "A".repeat(22) });
    const save = (n: string, user: string | null, mine: object[] = []) => as<number>(srv, "select public.save_push($1, $2, $3)", [JSON.stringify(sub(n)), user, JSON.stringify(mine)]);
    const targets = async (id: string, actor: string | null = null) => { const t = await as<{ staff: { endpoint: string }[]; member: { endpoint: string }[] }>(srv, "select public.push_targets($1, $2)", [id, actor]); return { staff: t.staff.map((x) => x.endpoint.split("/").pop()).sort(), member: t.member.map((x) => x.endpoint.split("/").pop()) }; };
    const p = await payload(), r = await submit(p);
    await save("hp-b1", b1.sub); await save("hp-b2", b2.sub); await save("hp-b2", b2.sub);
    expect(await save("hp-tamu", null, [{ code: r.code, hash: "salah" }])).toBe(0);
    expect(await save("hp-tamu", null, [{ code: r.code, hash: p.tracking_hash }])).toBe(1);
    expect(await targets(r.id)).toEqual({ staff: ["hp-b2"], member: ["hp-tamu"] });
    expect((await targets(r.id, b2.sub)).staff).toEqual([]);
    await review(b2, r.id);
    expect((await targets(r.id)).staff).toEqual(["hp-b1"]);
    // Akun yang dimatikan langsung berhenti menerima, dan perangkat ikut akun yang terakhir masuk.
    await q("update public.profiles set active = false where user_id = $1", [b1.sub]);
    expect((await targets(r.id)).staff).toEqual([]);
    await q("update public.profiles set active = true where user_id = $1", [b1.sub]);
    await save("hp-b1", b2.sub);
    expect((await targets(r.id)).staff).toEqual([]);
    for (let i = 0; i < 12; i++) await save(`banyak-${i}`, b2.sub);
    expect(await q("select count(*)::int n from public.push_subscriptions where user_id = $1", [b2.sub])).toEqual([{ n: 10 }]);
    await expect(as(b2, "select * from public.push_subscriptions")).rejects.toThrow(/permission denied/);
    await expect(as(b2, "select public.push_targets($1)", [r.id])).rejects.toThrow(/permission denied/);
  });
  it("laju belanja per tim cocok dengan buku kas dan mengabaikan pembayaran yang dibalik", async () => {
    const pace = async () => (await as<{ id: string; recent: number; n: number; first_on: string }[]>(b2, "select public.budget_pace()")).find((x) => x.id === "vtol") ?? { recent: 0, n: 0 };
    const before = await pace(), d = await direct(b1, { total: 60_000, teams: ["vtol"] });
    expect(await pace()).toMatchObject({ recent: before.recent + 60_000, n: before.n + 1 });
    const [x] = await q<{ id: string }>("select id from public.payments where transaction_id = $1", [d.id]);
    await as(b2, "select public.reverse_payment($1, 'Salah catat', false)", [x!.id]);
    expect((await pace()).recent).toBe(before.recent);
    await expect(as({ sub: randomUUID() }, "select public.budget_pace()")).rejects.toThrow("TIDAK_BERWENANG|");
  });
});
