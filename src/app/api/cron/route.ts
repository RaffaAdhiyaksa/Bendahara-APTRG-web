import { NextResponse } from "next/server";
import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { cleanup, runSync } from "@/server/google/sync";

export const maxDuration = 60;
/** Cron harian Vercel: menyusul antrean sinkronisasi, lalu membersihkan berkas sementara. */
export async function GET(req: Request) {
  const secret = env().CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ code: "TIDAK_BERWENANG" }, { status: 401 });
  const sync = await runSync(30).catch(() => ({ state: "gagal" }));
  return NextResponse.json({ sync, cleanup: await cleanup() });
}
