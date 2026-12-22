import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Kerangka payout untuk pengembangan berikutnya. NONAKTIF: tidak ada rute, halaman, atau provider nyata yang memakainya.
 * Penyimpanannya di memori dan hanya diuji dengan simulator. Sebelum dipakai sungguhan, pindahkan statusnya ke Postgres.
 */
export type PayoutState = "MENUNGGU_PERSETUJUAN" | "DISETUJUI" | "DIKIRIM" | "PERLU_REKONSILIASI" | "BERHASIL" | "GAGAL";
export type Payout = { key: string; amount: number; requestedBy: string; approvals: string[]; state: PayoutState };
export type PayoutEvent = { id: string; key: string; amount: number; result: "BERHASIL" | "GAGAL" };
export interface PayoutProvider {
  send(p: { key: string; amount: number }): Promise<void>;
  /** Hasil akhir menurut provider, atau null bila provider belum mengenal kuncinya. */
  lookup(key: string): Promise<PayoutEvent | null>;
  /** Sesuaikan dengan dokumentasi provider. Kembalikan null bila tanda tangannya salah. */
  verifyWebhook(raw: string, signature: string): PayoutEvent | null;
}
export class PayoutFlow {
  private all = new Map<string, Payout>();
  private seen = new Set<string>();
  constructor(private provider: PayoutProvider) {}
  get = (key: string) => this.all.get(key);
  request(key: string, amount: number, by: string): Payout {
    const old = this.all.get(key);
    if (old) { if (old.amount !== amount) throw new Error("Kunci sudah dipakai untuk nominal lain"); return old; }
    const p: Payout = { key, amount, requestedBy: by, approvals: [], state: "MENUNGGU_PERSETUJUAN" };
    this.all.set(key, p);
    return p;
  }
  approve(key: string, by: string) {
    const p = this.need(key, "MENUNGGU_PERSETUJUAN");
    if (by === p.requestedBy || p.approvals.includes(by)) throw new Error("Butuh dua pemeriksa berbeda selain pengaju");
    p.approvals.push(by);
    if (p.approvals.length === 2) p.state = "DISETUJUI";
  }
  /** Diterima API belum berarti lunas. Timeout masuk rekonsiliasi dan tidak pernah dikirim ulang otomatis. */
  async execute(key: string) {
    const p = this.need(key, "DISETUJUI");
    p.state = "DIKIRIM";
    try { await this.provider.send({ key, amount: p.amount }); } catch { if (p.state === "DIKIRIM") p.state = "PERLU_REKONSILIASI"; }
  }
  webhook(raw: string, signature: string): boolean {
    const e = this.provider.verifyWebhook(raw, signature);
    return e ? this.settle(e) : false;
  }
  async reconcile(key: string) { const e = await this.provider.lookup(key); return e ? this.settle(e) : false; }
  private settle(e: PayoutEvent) {
    const p = this.all.get(e.key);
    if (!p || this.seen.has(e.id) || (p.state !== "DIKIRIM" && p.state !== "PERLU_REKONSILIASI")) return false;
    this.seen.add(e.id);
    p.state = e.amount === p.amount ? e.result : "PERLU_REKONSILIASI";
    return true;
  }
  private need(key: string, state: PayoutState) { const p = this.all.get(key); if (p?.state !== state) throw new Error(`Payout tidak berstatus ${state}`); return p; }
}
export class PayoutSimulator implements PayoutProvider {
  sent: string[] = [];
  results = new Map<string, PayoutEvent>();
  constructor(private secret: string, private mode: "ok" | "timeout" = "ok") {}
  async send({ key, amount }: { key: string; amount: number }) {
    this.sent.push(key);
    this.results.set(key, { id: `evt-${key}`, key, amount, result: "BERHASIL" });
    if (this.mode === "timeout") throw new Error("timeout");
  }
  lookup = async (key: string) => this.results.get(key) ?? null;
  sign = (raw: string) => createHmac("sha256", this.secret).update(raw).digest("hex");
  verifyWebhook(raw: string, signature: string) {
    const a = Buffer.from(this.sign(raw)), b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b) ? (JSON.parse(raw) as PayoutEvent) : null;
  }
}
