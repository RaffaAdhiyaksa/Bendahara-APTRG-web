// Pengganti layanan AI untuk E2E. Tidak ada foto yang keluar dari komputer ini. Jawabannya dipilih dari lebar foto.
import { createServer } from "node:http";
import sharp from "sharp";

const tanggal = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() - 864e5));
const baut = { name: "Baut M3x30", qty: 50, unit: "pcs", unit_price: 1000, subtotal: 50_000 }, kabel = { name: "Kabel AWG 22", qty: 2.5, unit: "meter", unit_price: 20_000, subtotal: 50_000 };
const JAWABAN = {
  900: { readable: true, date: tanggal, total: 100_000, items: [baut, kabel] },
  880: { readable: true, date: tanggal, total: 25_000, items: [{ name: "Lem", qty: 3, unit: "botol", unit_price: 8333, subtotal: 25_000 }] },
  860: { readable: false, date: null, total: null, items: [] },
};
createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.method === "GET") return send(200, {});
  const b = JSON.parse(raw), url = b.messages[0].content.find((c) => c.type === "image_url").image_url.url;
  if (req.url !== "/v1/chat/completions" || req.headers.authorization !== "Bearer kunci-tiruan" || b.model !== "tiruan/nota" || !b.response_format.json_schema.strict || !b.providerOptions.gateway.disallowPromptTraining) return send(400, { error: "permintaan salah" });
  const { width } = await sharp(Buffer.from(url.split(",")[1], "base64")).metadata();
  // Lebar lain dianggap layanan sedang bermasalah.
  if (!JAWABAN[width]) return send(500, { error: "gagal" });
  send(200, { choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(JAWABAN[width]) } }] });
}).listen(3199);
