import type { Status } from "@/lib/domain";
import { linkSchema, lookupSchema } from "@/lib/schema";
import { hmac, trackingHash } from "@/server/crypto";
import { remember } from "@/server/device";
import { AppError, clientKey, mutation, must, rateLimit } from "@/server/http";
import { serviceClient } from "@/server/supabase";

/** Link pribadi membuka status dan membuat perangkat mengingatnya. Kode dan nomor WA hanya bisa membaca status. */
export const POST = mutation(async (raw, req): Promise<Status> => {
  await rateLimit("lacak", clientKey(req), 200, 600);
  const db = serviceClient();
  if (raw && typeof raw === "object" && "link" in raw) {
    const [code, token] = linkSchema.parse(raw).link.split(".") as [string, string];
    const found: Status | null = await must(db.rpc("track_status", { p_code: code, p_hash: trackingHash(token) }));
    if (!found) throw new AppError("TIDAK_DITEMUKAN", "Link status ini tidak berlaku. Minta link baru ke bendahara.", 404);
    await remember(code, token);
    return found;
  }
  const { code, wa } = lookupSchema.parse(raw);
  await rateLimit("lacak-wa", clientKey(req), 60, 600);
  // Batas per kode juga, supaya nomor WA tidak bisa ditebak dari banyak alamat.
  await rateLimit("lacak-kode", hmac("kode", code).toString("base64url").slice(0, 22), 10, 3600);
  const found: Status | null = await must(db.rpc("track_by_wa", { p_code: code, p_wa: wa }));
  if (!found) throw new AppError("TIDAK_DITEMUKAN", "Kode atau nomor WA tidak cocok.", 404);
  return found;
});
