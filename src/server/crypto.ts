import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
export const md5 = (v: Buffer) => createHash("md5").update(v).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");
export const hmac = (label: string, v: string) => createHmac("sha256", Buffer.from(env().TOKEN_SECRET, "base64")).update(`${label}\0${v}`).digest();

export function safeEqual(a: string, b: string) {
  const [x, y] = [createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest()];
  return timingSafeEqual(x, y);
}

/** AES-256-GCM. `context` mengikat ciphertext ke kegunaannya. */
export function encrypt(plain: string, context: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", Buffer.from(env().ACCOUNT_ENC_KEY, "base64"), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}
export function decrypt(sealed: string, context: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Format data terenkripsi tidak dikenal");
  const d = createDecipheriv("aes-256-gcm", Buffer.from(env().ACCOUNT_ENC_KEY, "base64"), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(context)).setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Token pelacakan 160 bit. Diturunkan dari kunci idempotensi, jadi retry mendapat token sama tanpa menyimpannya. */
export function trackingToken(idempotencyKey: string): string {
  return [...hmac("lacak", idempotencyKey)].map((b) => ALPHABET[b & 31]).join("");
}
export const formatToken = (t: string) => t.match(/.{1,4}/g)!.join("-");
export const trackingHash = (t: string) => sha256(`lacak:${t}`);
