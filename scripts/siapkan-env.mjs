// Membuat .env.local untuk Supabase lokal dengan kunci acak. Tidak menimpa file yang sudah ada.
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { generateVAPIDKeys } from "web-push";

if (existsSync(".env.local")) { console.log(".env.local sudah ada, tidak diubah."); process.exit(0); }
const out = execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const get = (k) => out.match(new RegExp(`^${k}="?([^"\\r\\n]+)"?`, "m"))?.[1] ?? "";
const vapid = generateVAPIDKeys();
const key = () => randomBytes(32).toString("base64");
writeFileSync(".env.local", Object.entries({
  APP_URL: "http://localhost:3000", SUPABASE_URL: get("API_URL"), SUPABASE_ANON_KEY: get("ANON_KEY"), SUPABASE_SERVICE_ROLE_KEY: get("SERVICE_ROLE_KEY"),
  ACCOUNT_ENC_KEY: key(), TOKEN_SECRET: key(), CRON_SECRET: randomBytes(24).toString("hex"),
  VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
}).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
console.log(".env.local dibuat.");
