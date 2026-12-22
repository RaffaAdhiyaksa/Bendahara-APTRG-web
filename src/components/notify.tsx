"use client";
import { MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { messageOf } from "@/lib/client";
import { CopyButton } from "./copy";
import { useRequest } from "./staff-client";
import { Button, Notice } from "./ui";
import { Spinner } from "./uploads";

/** Buka WhatsApp pemohon dengan kabar dan link status yang sudah terisi. Tanpa nomor WA, pesannya disalin. */
export function NotifyButton({ id, hasWa, primary }: { id: string; hasWa: boolean; primary: boolean }) {
  const request = useRequest();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const run = async () => {
    // Tab dibuka saat diklik, sebelum menunggu server, supaya tidak diblokir browser.
    const tab = hasWa ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    setBusy(true); setProblem("");
    try {
      const r = await request<{ text: string; url: string | null }>("/api/bendahara/kabari", { id });
      setText(r.text);
      if (tab && r.url) tab.location.replace(r.url);
      router.refresh();
    } catch (e) { tab?.close(); setProblem(messageOf(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <Button variant={primary ? "utama" : "garis"} className="w-full" disabled={busy} onClick={run}>{busy ? <Spinner /> : <MessageCircle size={18} aria-hidden />}{hasWa ? "Kabari lewat WhatsApp" : "Siapkan pesan untuk pemohon"}</Button>
      {text && <div className="masuk space-y-2"><p className="whitespace-pre-wrap break-words rounded-xl bg-canvas px-4 py-3 text-sm">{text}</p><CopyButton text={text} label="Salin pesan" /></div>}
      {problem && <Notice tone="buruk" live>{problem}</Notice>}
    </div>
  );
}
