"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Ambil data terbaru saat pengguna kembali ke tab ini, misalnya dari WhatsApp atau aplikasi bank. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    const run = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [router]);
  return null;
}
