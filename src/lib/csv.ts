export type Mutation = { occurred_on: string; direction: "MASUK" | "KELUAR"; amount: number; description: string; reference: string };
export type Mapping = { date: number; description: number; reference: number; debit: number; credit: number; amount: number; direction: number };
export const NONE = -1;

/** Pembaca CSV dengan kutip ganda. Pemisah ditebak dari baris yang paling banyak kolomnya. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const read = (sep: string) => {
    const rows: string[][] = [];
    let row: string[] = [], cell = "", quoted = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i]!;
      if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === "") quoted = true;
      else if (c === sep) { row.push(cell.trim()); cell = ""; }
      else if (c === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
      else if (c !== "\r") cell += c;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter((r) => r.some(Boolean));
  };
  return [";", ",", "\t"].map(read).reduce((a, b) => (Math.max(0, ...b.map((r) => r.length)) > Math.max(0, ...a.map((r) => r.length)) ? b : a));
}
export function parseDate(v: string): string | null {
  const t = v.trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t), n = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(t);
  const [y, mo, d] = m ? [m[1], m[2], m[3]] : n ? [n[3]!.length === 2 ? `20${n[3]}` : n[3], n[2], n[1]] : [];
  if (!y || !mo || !d) return null;
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`, at = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(iso) ? iso : null;
}
/** Rupiah bulat bertanda. Menerima 1.250.000,00 dan 1,250,000.00; pecahan selain nol ditolak. */
export function parseAmount(v: string): number | null {
  const neg = /^\s*[-(]/.test(v), s = v.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  const m = /^(.*)[.,](\d{1,2})$/.exec(s);
  if (m && Number(m[2]) !== 0) return null;
  const n = Number((m ? m[1]! : s).replace(/[.,]/g, ""));
  return Number.isSafeInteger(n) ? (neg ? -n : n) : null;
}
export function guessMapping(header: string[]): Mapping {
  const at = (re: RegExp) => header.findIndex((h) => re.test(h.toLowerCase()));
  return { date: at(/tanggal|date|tgl/), description: at(/keterangan|deskripsi|description|uraian|remark/), reference: at(/ref/), debit: at(/debit|debet|keluar/), credit: at(/kredit|credit|masuk/), amount: at(/nominal|jumlah|amount|mutasi/), direction: at(/^(tipe|type|jenis|d\/k|db\/cr|dk)$/) };
}
/** Terapkan pemetaan kolom. Baris yang tidak jelas dilaporkan, tidak ditebak. */
export function mapRows(rows: string[][], m: Mapping): { ok: Mutation[]; bad: { line: number; reason: string }[] } {
  const ok: Mutation[] = [], bad: { line: number; reason: string }[] = [];
  const split = m.debit !== NONE && m.credit !== NONE;
  rows.forEach((r, i) => {
    const fail = (reason: string) => bad.push({ line: i + 2, reason });
    const date = parseDate(r[m.date] ?? "");
    if (!date) return fail("Tanggal tidak terbaca");
    let amount: number | null, direction: Mutation["direction"] | null = null;
    if (split) {
      const d = Math.abs(parseAmount(r[m.debit] ?? "") ?? 0), c = Math.abs(parseAmount(r[m.credit] ?? "") ?? 0);
      if (!d === !c) return fail("Isi debit atau kredit, salah satu");
      amount = d || c; direction = d ? "KELUAR" : "MASUK";
    } else {
      const raw = parseAmount(r[m.amount] ?? "");
      amount = raw && Math.abs(raw);
      const mark = (m.direction === NONE ? r[m.amount] ?? "" : r[m.direction] ?? "").toUpperCase();
      if (/\b(DB|DEBIT|DEBET|D|KELUAR)\b/.test(mark)) direction = "KELUAR";
      else if (/\b(CR|KREDIT|CREDIT|K|C|MASUK)\b/.test(mark)) direction = "MASUK";
      else if (raw && raw < 0) direction = "KELUAR";
    }
    if (!amount) return fail("Nominal tidak terbaca");
    if (!direction) return fail("Arah uang tidak jelas");
    ok.push({ occurred_on: date, direction, amount, description: (r[m.description] ?? "").slice(0, 500), reference: (r[m.reference] ?? "").slice(0, 80) });
  });
  return { ok, bad };
}
