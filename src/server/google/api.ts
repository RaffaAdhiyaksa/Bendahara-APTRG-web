import "server-only";
import { randomUUID } from "node:crypto";

export type Fetch = typeof fetch;
export class GoogleError extends Error { constructor(message: string, public status: number) { super(message); } }

export const SCOPE_BASE = ["openid", "email", "https://www.googleapis.com/auth/drive.file"];
/** Izin tambahan, hanya bila pengelola ingin web membaca Masteran. Tidak ada izin tulis ke file yang bukan buatan aplikasi ini. */
export const SCOPE_MASTERAN = "https://www.googleapis.com/auth/spreadsheets.readonly";

export async function exchangeToken(params: Record<string, string>, f: Fetch = fetch) {
  const r = await f("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams(params) });
  const d = (await r.json()) as { access_token?: string; refresh_token?: string; scope?: string; id_token?: string; error?: string };
  if (!r.ok || !d.access_token) throw new GoogleError(d.error === "invalid_grant" ? "Izin Google sudah dicabut atau kedaluwarsa. Hubungkan ulang." : "Google menolak permintaan token.", r.status);
  return d as typeof d & { access_token: string };
}

type Cell = string | number | boolean | null;
export type DriveFile = { id: string; md5Checksum?: string; name?: string };

/** Klien REST tipis untuk Sheets dan Drive. `f` bisa diganti di pengujian. */
export class GoogleApi {
  constructor(private token: () => Promise<string>, private f: Fetch = fetch) {}

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const r = await this.f(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await this.token()}` }, signal: AbortSignal.timeout(25_000) });
    if (!r.ok) {
      const reason = r.status === 429 ? "Kuota Google habis sementara" : r.status === 404 ? "File Google tidak ditemukan" : r.status === 403 ? "Google menolak akses atau kuota penuh" : "Google sedang bermasalah";
      throw new GoogleError(`${reason} (${r.status})`, r.status);
    }
    return r;
  }
  private async json<T>(url: string, method = "GET", body?: unknown): Promise<T> {
    const r = await this.call(url, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    return (await r.json()) as T;
  }

  // ---- Sheets ----
  createSpreadsheet(title: string, tabs: { title: string; header: string[] }[]) {
    return this.json<{ spreadsheetId: string }>("https://sheets.googleapis.com/v4/spreadsheets", "POST", {
      properties: { title, locale: "in_ID", timeZone: "Asia/Jakarta" },
      sheets: tabs.map((t) => ({
        properties: { title: t.title, gridProperties: { frozenRowCount: 1, columnCount: t.header.length } },
        data: [{ startRow: 0, startColumn: 0, rowData: [{ values: t.header.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }] }],
      })),
    });
  }
  async values(id: string, range: string, serial = false): Promise<Cell[][]> {
    const q = serial ? "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER" : "?valueRenderOption=UNFORMATTED_VALUE";
    return (await this.json<{ values?: Cell[][] }>(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}${q}`)).values ?? [];
  }
  /** RAW: teks pengguna tidak pernah ditafsirkan sebagai formula. */
  update(id: string, data: { range: string; values: Cell[][] }[]) {
    return this.json(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, "POST", { valueInputOption: "RAW", data });
  }
  append(id: string, range: string, values: Cell[][]) {
    return this.json(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, "POST", { values });
  }

  // ---- Drive ----
  async permissions(id: string) {
    return (await this.json<{ permissions?: { type: string; role: string }[] }>(`https://www.googleapis.com/drive/v3/files/${id}?fields=permissions(type,role)`)).permissions ?? [];
  }
  async findByKey(key: string): Promise<DriveFile | null> {
    const q = encodeURIComponent(`appProperties has { key='aptrg' and value='${key.replace(/[\\']/g, "\\$&")}' } and trashed=false`);
    return (await this.json<{ files: DriveFile[] }>(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,md5Checksum)&pageSize=1`)).files[0] ?? null;
  }
  createFolder(name: string, key: string, parent?: string) {
    return this.json<DriveFile>("https://www.googleapis.com/drive/v3/files?fields=id", "POST", {
      name, mimeType: "application/vnd.google-apps.folder", appProperties: { aptrg: key }, ...(parent ? { parents: [parent] } : {}),
    });
  }
  async upload(p: { name: string; key: string; parent: string; mime: string; body: Buffer }): Promise<DriveFile> {
    const b = `aptrg-${randomUUID()}`;
    const meta = JSON.stringify({ name: p.name, parents: [p.parent], appProperties: { aptrg: p.key } });
    const body = Buffer.concat([
      Buffer.from(`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\ncontent-type: ${p.mime}\r\n\r\n`), p.body, Buffer.from(`\r\n--${b}--`),
    ]);
    const r = await this.call("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum", { method: "POST", body: new Uint8Array(body), headers: { "content-type": `multipart/related; boundary=${b}` } });
    return (await r.json()) as DriveFile;
  }
  async metadata(id: string) {
    return this.json<DriveFile & { trashed?: boolean }>(`https://www.googleapis.com/drive/v3/files/${id}?fields=id,md5Checksum,trashed`);
  }
  download(id: string) {
    return this.call(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  }
}
