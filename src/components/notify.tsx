"use client";
import { MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, messageOf } from "@/lib/client";
import { CopyButton } from "./copy";
import { useRequest } from "./staff-client";
import { Button, buttonClass, Problem } from "./ui";
import { Spinner } from "./uploads";

/** Buka WhatsApp pemohon dengan kabar dan link status yang sudah terisi. Tanpa nomor WA, pesannya disalin. */
export function NotifyButton({ id, hasWa, primary }: { id: string; hasWa: boolean; primary: boolean }) {
  const request = useRequest();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState<{ text: string; url: string | null } | null>(null);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const run = async () => {
    // Tab dibuka saat diklik, sebelum menunggu server, supaya tidak diblokir browser.
    const tab = hasWa ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    setBusy(true); setProblem(null);
    try {
      const r = await request<NonNullable<typeof news>>("/api/bendahara/kabari", { id });
      setNews(r);
      if (tab && r.url) tab.location.replace(r.url);
      router.refresh();
    } catch (e) { tab?.close(); setProblem(e instanceof ApiError ? e : new ApiError("GAGAL", messageOf(e))); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <Button variant={primary ? "utama" : "garis"} className="w-full" disabled={busy} onClick={run}>{busy ? <Spinner /> : <MessageCircle size={18} aria-hidden />}{hasWa ? "Kabari lewat WhatsApp" : "Siapkan pesan untuk pemohon"}</Button>
      {news && <div className="masuk space-y-2"><p className="whitespace-pre-wrap break-words rounded-xl bg-canvas px-4 py-3 text-sm">{news.text}</p>
        {/* Cadangan bila tab barunya diblokir browser atau aplikasi WhatsApp tidak terbuka sendiri. */}
        <div className="flex flex-wrap gap-2">{news.url && <a href={news.url} target="_blank" rel="noopener noreferrer" className={buttonClass("garis")}>Buka WhatsApp</a>}<CopyButton text={news.text} label="Salin pesan" /></div></div>}
      {problem && <Problem error={problem} />}
    </div>
  );
}
