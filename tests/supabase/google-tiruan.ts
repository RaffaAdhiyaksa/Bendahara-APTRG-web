import { createHash } from "node:crypto";

type File = { id: string; name: string; key: string; parents: string[]; body?: Buffer; md5Checksum?: string; mime?: string };
/** Tiruan Sheets dan Drive di memori, cukup untuk endpoint yang dipakai aplikasi. */
export class FakeGoogle {
  tabs = new Map<string, unknown[][]>();
  files = new Map<string, File>();
  sharing = "user";
  down = false;
  corrupt = false;
  /** Tulisan diterima, tapi responsnya hilang di jalan. */
  loseNextAppend = false;
  fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), body = init.body, json = () => JSON.parse(String(body));
    if (this.down) return new Response("{}", { status: 503 });
    const range = decodeURIComponent(url.pathname.split("/values/")[1] ?? "");
    if (url.pathname.endsWith("/values:batchUpdate")) {
      if (json().valueInputOption !== "RAW") throw new Error("Harus RAW");
      for (const d of json().data as { range: string; values: unknown[][] }[]) { const [tab, cells] = d.range.split("!"); this.tabs.get(tab!)![Number(/\d+/.exec(cells!)![0]) - 1] = d.values[0]!; }
      return Response.json({});
    }
    if (range.endsWith(":append")) {
      if (url.searchParams.get("valueInputOption") !== "RAW") throw new Error("Harus RAW");
      this.tabs.get(range.split("!")[0]!)!.push(...json().values);
      if (this.loseNextAppend) { this.loseNextAppend = false; throw new Error("socket putus"); }
      return Response.json({});
    }
    if (range) {
      const [tab, cells] = range.split("!") as [string, string], rows = this.tabs.get(tab)!;
      if (/^A1:[A-Z]1$/.test(cells)) return Response.json({ values: rows.slice(0, 1) });
      return Response.json({ values: rows.slice(1).map((r) => (cells === "A2:A" ? r.slice(0, 1) : r)) });
    }
    if (url.pathname.startsWith("/upload/")) {
      const raw = Buffer.from(body as Uint8Array), parts = raw.toString("latin1").split("\r\n\r\n"), meta = JSON.parse(Buffer.from(parts[1]!.split("\r\n--")[0]!, "latin1").toString());
      const from = raw.indexOf("\r\n\r\n", raw.indexOf("\r\n\r\n") + 4) + 4, content = raw.subarray(from, raw.lastIndexOf("\r\n--"));
      return Response.json(this.add(meta, this.corrupt ? Buffer.from("rusak") : content));
    }
    if (url.pathname === "/drive/v3/files" && init.method === "POST") return Response.json(this.add(json()));
    if (url.pathname === "/drive/v3/files") {
      const key = /value='(.*)' }/.exec(url.searchParams.get("q")!)![1];
      return Response.json({ files: [...this.files.values()].filter((f) => f.key === key).map(({ id, name, md5Checksum }) => ({ id, name, md5Checksum })) });
    }
    const id = url.pathname.split("/").pop()!;
    if (url.searchParams.get("fields")?.startsWith("permissions")) return Response.json({ permissions: [{ type: this.sharing, role: "owner" }] });
    const f = this.files.get(id);
    return f ? Response.json({ id, md5Checksum: f.md5Checksum, trashed: false }) : new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  private add(meta: { name: string; parents?: string[]; appProperties: { aptrg: string } }, body?: Buffer) {
    const f: File = { id: `drive-${crypto.randomUUID()}`, name: meta.name, key: meta.appProperties.aptrg, parents: meta.parents ?? [], body, md5Checksum: body && createHash("md5").update(body).digest("hex") };
    this.files.set(f.id, f);
    return { id: f.id, md5Checksum: f.md5Checksum };
  }
  path(f: File): string { const p = this.files.get(f.parents[0] ?? ""); return p ? `${this.path(p)}/${f.name}` : f.name; }
}
