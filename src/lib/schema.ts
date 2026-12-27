import { z } from "zod";
import { ACCEPTED_MIME, MAX_FILE_BYTES, MAX_PDF_BYTES, PDF_TOO_BIG, type NotaReading, QTY_PATTERN, normalizeWa, subtotal, wibDate } from "./domain";

const text = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, `Maksimal ${max} karakter.`);
const optionalText = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter.`);
export const uuid = z.uuid("Data tidak valid.");
export const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Isi tanggal.").refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), "Tanggal tidak valid.");
export const money = z.number({ error: "Isi nominal." }).int("Gunakan rupiah bulat.").min(1, "Isi nominal.").max(1_000_000_000_000, "Nominal terlalu besar.");
export const reason = text(5, 500, "Tulis alasan minimal 5 karakter.");

export const itemSchema = z.object({
  name: text(1, 120, "Isi nama barang."),
  qty: z.string().trim().regex(QTY_PATTERN, "Isi jumlah, misalnya 2 atau 1,5.").refine((q) => Number(q.replace(",", ".")) > 0, "Jumlah harus lebih dari nol."),
  unit: text(1, 20, "Isi satuan."),
  unit_price: money,
  receipt_file_id: z.uuid("Pilih nota untuk barang ini."),
}).refine((i) => subtotal(i.qty, i.unit_price) > 0, { path: ["unit_price"], message: "Subtotal harus lebih dari nol." });

export const purchaseSchema = z.object({
  buyer_name: text(2, 80, "Isi nama pembeli."),
  contact_wa: z.string().refine((v) => normalizeWa(v) !== null, "Isi nomor WA, misalnya 0812 3456 7890."),
  purpose: text(3, 200, "Isi kebutuhan minimal 3 karakter."),
  team_ids: z.array(z.string().max(40)).min(1, "Pilih minimal satu tim.").max(50, "Terlalu banyak tim.").refine((t) => new Set(t).size === t.length, "Tim tidak boleh sama."),
  purchase_date: dateString,
  late_reason: optionalText(500),
});
export const evidenceSchema = z.object({
  items: z.array(itemSchema).min(1, "Tambahkan minimal satu barang.").max(50, "Maksimal 50 barang."),
  /** Semua foto nota, termasuk yang tidak dipilih untuk barang mana pun. Halaman versi lama tidak mengirimnya. */
  nota_file_ids: z.array(uuid).max(12, "Maksimal 12 nota.").optional(),
  acc_file_id: z.uuid("Unggah screenshot ACC kapten."),
  invoice_file_ids: z.array(uuid).max(5, "Maksimal 5 invoice."),
});
export const accountNumber = z.string().trim().transform((v) => v.replace(/[\s.-]/g, "")).pipe(z.string().regex(/^\d{6,20}$/, "Isi 6 sampai 20 angka."));
export const recipientSchema = z.object({
  bank: text(2, 40, "Isi nama bank."),
  account: accountNumber,
  name: text(2, 80, "Isi nama pemilik rekening."),
});

export const trackingCode = z.string().trim().toUpperCase().regex(/^(RB|PL)-\d{4}-\d{4,8}$/, "Kode berbentuk RB-2627-0001 atau PL-2627-0001.");
const guestBase = purchaseSchema.extend(evidenceSchema.shape).extend({ declared: z.literal(true, "Centang pernyataan dulu."), idempotency_key: uuid });
export const guestReimburseSchema = guestBase.extend({
  kind: z.literal("REIMBURSE"),
  // Nomor kosong berarti memakai rekening pengajuan lama (account_from) yang diingat perangkat ini.
  recipient: recipientSchema.extend({ account: z.union([z.literal(""), accountNumber]), account_from: trackingCode.optional() })
    .refine((r) => r.account !== "" || r.account_from, { path: ["account"], message: "Isi 6 sampai 20 angka." }),
});
/** Pembelian langsung dibayar bendahara, jadi tidak meminta rekening. */
export const guestSubmitSchema = z.discriminatedUnion("kind", [guestReimburseSchema, guestBase.extend({ kind: z.literal("LANGSUNG") })]);
export const reviseRecipient = recipientSchema.extend({ account: z.union([z.literal(""), accountNumber]) });
/** Rekening kosong hanya diterima database untuk pembelian langsung. */
export const reviseSchema = guestBase.extend({ recipient: reviseRecipient.nullable() });

export const paymentSchema = z.object({
  amount: money, paid_on: dateString, reference: optionalText(80), proof_file_id: z.uuid("Unggah bukti bayar."), note: optionalText(500),
});
const optionalWa = z.string().refine((v) => v.trim() === "" || normalizeWa(v) !== null, "Nomor WA tidak valid.");
export const recordSchema = z.discriminatedUnion("kind", [
  purchaseSchema.extend(evidenceSchema.shape).extend({
    kind: z.literal("REIMBURSE"), contact_wa: optionalWa, recipient: recipientSchema, duplicate_note: optionalText(500), idempotency_key: uuid,
  }),
  purchaseSchema.extend(evidenceSchema.shape).extend({
    kind: z.literal("LANGSUNG"), contact_wa: optionalWa, acc_file_id: uuid.nullable(), fund_source: text(2, 80, "Isi sumber dana."),
    payment: paymentSchema, duplicate_note: optionalText(500), idempotency_key: uuid,
  }),
]);

export const TRACK_LINK = /^(RB|PL)-\d{4}-\d{4,8}\.[0-9A-Z]{32}$/;
export const codeSchema = z.object({ code: trackingCode });
/** Link pribadi (kode.token) atau cadangannya, kode dan nomor WA. */
export const linkSchema = z.object({ link: z.string().regex(TRACK_LINK, "Link status tidak lengkap. Salin ulang seluruh linknya.") });
export const lookupSchema = z.object({
  code: trackingCode, wa: z.string().refine((v) => normalizeWa(v) !== null, "Isi nomor WA, misalnya 0812 3456 7890.").transform((v) => normalizeWa(v)!),
});
/** Server mengirim ke alamat ini, jadi hanya layanan notifikasi resmi browser yang diterima. */
const PUSH_HOST = /^(fcm\.googleapis\.com|[\w-]+\.push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|[\w-]*\.?web\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;
const pushEndpoint = z.url("Langganan tidak sah.").max(1000).refine((u) => { const { protocol, hostname, port, username } = new URL(u); return protocol === "https:" && !port && !username && PUSH_HOST.test(hostname); }, "Layanan notifikasi browser ini belum didukung.");
export const pushSchema = z.discriminatedUnion("active", [
  z.object({ active: z.literal(true), staff: z.boolean(), first: z.boolean(), endpoint: pushEndpoint, p256dh: z.string().regex(/^[\w-]{86,88}=?$/), auth: z.string().regex(/^[\w-]{22}={0,2}$/) }),
  z.object({ active: z.literal(false), staff: z.boolean().optional(), endpoint: pushEndpoint }),
]);
export const uploadStartSchema = z.object({
  kind: z.enum(["NOTA", "ACC_KAPTEN", "INVOICE", "BUKTI_BAYAR"]),
  name: z.string().trim().min(1).max(150), mime: z.enum(ACCEPTED_MIME), size: z.number().int().min(1).max(MAX_FILE_BYTES),
}).refine((f) => f.mime !== "application/pdf" || f.size <= MAX_PDF_BYTES, { message: PDF_TOO_BIG, path: ["size"] });
/** Jawaban model tidak dipercaya begitu saja: yang tidak masuk akal dibuang, dan baris yang dikali tidak pas ditulis sebagai satu paket. */
export const readingSchema = z.object({
  readable: z.boolean(), date: z.string().nullable(), total: z.number().nullable(),
  items: z.array(z.object({ name: z.string(), qty: z.number(), unit: z.string(), unit_price: z.number(), subtotal: z.number() })),
}).transform((r): NotaReading => {
  const items = r.readable ? r.items.flatMap((i) => {
    const name = i.name.replace(/\s+/g, " ").trim(), unit = i.unit.trim().slice(0, 20) || "pcs", qty = String(Math.round(i.qty * 1000) / 1000).replace(".", ","), price = Math.round(i.unit_price), sum = Math.round(i.subtotal);
    if (!name || sum < 1) return [];
    const exact = price > 0 && QTY_PATTERN.test(qty) && subtotal(qty, price) === sum;
    const row = exact ? { name: name.slice(0, 120), qty, unit, unit_price: price } : { name: `${name.slice(0, 90)}${qty === "1" ? "" : ` (${qty} ${unit})`}`, qty: "1", unit: qty === "1" ? unit : "paket", unit_price: sum };
    return money.safeParse(row.unit_price).success ? [row] : [];
  }).slice(0, 50) : [];
  const date = r.readable && dateString.safeParse(r.date).success && r.date! <= wibDate() && r.date! > "2020" ? r.date : null, total = r.total === null || !r.readable ? null : Math.round(r.total);
  return { readable: r.readable && (items.length > 0 || !!total), date, total: money.safeParse(total).success ? total : null, items };
});
export const loginSchema = z.object({ username: text(3, 32, "Isi username."), password: z.string().min(1, "Isi password.").max(200) });
export const passwordSchema = z.string().min(12, "Minimal 12 karakter.").max(72, "Maksimal 72 karakter.");

const budgetAmount = z.number().int().min(0).max(1_000_000_000_000, "Nominal terlalu besar.");
/** Tindakan bendahara: satu skema per RPC. Hak akses ditegakkan di fungsi SQL-nya. */
export const staffActions = {
  review: z.object({ p_id: uuid, p_version: z.number().int().positive(), p_decision: z.enum(["SETUJUI", "MINTA_REVISI", "TOLAK"]), p_reason: optionalText(500).optional() }),
  late: z.object({ p_id: uuid, p_decision: z.enum(["TANPA_SANKSI", "SANKSI"]), p_amount: money.nullable(), p_note: reason }),
  claim: z.object({ p_id: uuid, p_mode: z.enum(["MANDIRI", "FORM_B1"]) }),
  release: z.object({ p_id: uuid, p_reason: reason }),
  resolvePayment: z.object({ p_payment: uuid, p_decision: z.enum(["TERIMA", "BATALKAN"]), p_reason: reason, p_amount: money.nullable() }),
  reversePayment: z.object({ p_payment: uuid, p_reason: reason, p_reopen: z.boolean() }),
  opening: z.object({ p_amount: z.number().int().min(0).max(1_000_000_000_000), p_reason: reason }),
  income: z.object({ p: z.object({ id: uuid, amount: money, received_on: dateString, source: text(2, 120, "Isi sumber."), reference: optionalText(80), note: optionalText(500), verify: z.boolean().optional() }) }),
  decideIncome: z.object({ p_id: uuid, p_decision: z.enum(["VERIFIKASI", "BATALKAN"]), p_reason: optionalText(500).optional() }),
  budget: z.object({ p_team: z.string().max(40), p_amount: budgetAmount, p_reason: reason }),
  /** Satu isian per tim, dinamai dengan ID timnya. Yang kosong tidak diubah. */
  budgets: z.object({ p_reason: reason }).catchall(budgetAmount.nullable()).transform(({ p_reason, ...p_amounts }) => ({ p_amounts, p_reason })),
  importMutations: z.object({
    p_file: z.string().min(1).max(150),
    p_rows: z.array(z.object({ occurred_on: dateString, direction: z.enum(["MASUK", "KELUAR"]), amount: money, description: z.string().max(500), reference: z.string().max(80) })).min(1).max(2000),
  }),
  mutationCandidates: z.object({ p_id: uuid }),
  resolveMutation: z.object({ p_id: uuid, p_action: z.enum(["COCOKKAN", "ABAIKAN", "LEPAS"]), p_target: uuid.nullable(), p_note: optionalText(500) }),
  settings: z.object({ p_wa: optionalWa.transform((v) => normalizeWa(v) ?? ""), p_late_policy: optionalText(500), p_mfa: z.boolean(), p_form_b1: z.boolean() }),
  /** Tim baru tidak mengirim ID; database membuatnya dari nama. */
  team: z.object({ p_id: z.string().regex(/^[a-z0-9-]{2,40}$/, "ID tim tidak valid.").nullable(), p_name: text(2, 60, "Isi nama tim."), p_position: z.number().int().min(1).max(999), p_active: z.boolean() }),
  permission: z.object({ p_role: z.enum(["B1", "B2"]), p_permission: z.string().max(40), p_enabled: z.boolean() }),
  retrySync: z.object({}),
} as const;
export type StaffAction = keyof typeof staffActions;
export const STAFF_RPC: Record<StaffAction, string> = {
  review: "review_transaction", late: "decide_late", claim: "claim_payment", release: "release_payment", resolvePayment: "resolve_payment",
  reversePayment: "reverse_payment", opening: "set_opening_balance", income: "record_income", decideIncome: "decide_income", budget: "set_budget", budgets: "set_budgets",
  importMutations: "import_mutations", mutationCandidates: "mutation_candidates", resolveMutation: "resolve_mutation", settings: "save_settings",
  team: "save_team", permission: "set_role_permission", retrySync: "retry_jobs",
};
