"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { messageOf } from "@/lib/client";
import { useRequest } from "./staff-client";
import { Button, Notice } from "./ui";
import { Spinner } from "./uploads";

type Preview = { tab: string; id: string; action: string; summary: string }[];
export function IntegrationActions({ connected, ready, masteran, manage, pay }: { connected: boolean; ready: boolean; masteran: boolean; manage: boolean; pay: boolean }) {
  const router = useRouter();
  const request = useRequest();
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [diff, setDiff] = useState<{ code: string; problem: string }[] | null>(null);
  const run = async (action: string) => {
    setBusy(action); setProblem(""); setMessage(""); setPreview(null); setDiff(null);
    try {
      const d = await request<Record<string, never>>("/api/bendahara/integrasi", { action }, 65_000);
      if (action === "pratinjau") setPreview(d.rows as unknown as Preview);
      else if (action === "selisih") setDiff(d.rows as never);
      else if (action === "sinkron") { const r = d as unknown as { state: string; ok: number; failed: number }; setMessage(r.state === "belum_terhubung" ? "Google belum terhubung. Data tetap antre dan aman di aplikasi." : r.state === "sibuk" ? "Sinkronisasi lain sedang berjalan." : `${r.ok} pekerjaan selesai, ${r.failed} gagal dan akan dicoba lagi.`); }
      else if (action === "baca_form") { const r = Object.entries((d as unknown as { result: Record<string, number> }).result); setMessage(r.length ? r.map(([k, n]) => `${k.toLowerCase().replaceAll("_", " ")}: ${n}`).join(", ") : "Belum ada respons form."); }
      else setMessage(action === "siapkan" ? "Spreadsheet dan folder staging siap." : "Koneksi Google diputus dari aplikasi.");
      router.refresh();
    } catch (e) { setProblem(messageOf(e)); } finally { setBusy(""); }
  };
  const button = (a: string, label: string, primary = false) => <Button key={a} variant={primary ? "utama" : "garis"} disabled={!!busy} onClick={() => run(a)}>{busy === a && <Spinner />}{label}</Button>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">{ready && button("sinkron", "Sinkronkan sekarang", true)}{connected && !ready && manage && button("siapkan", "Siapkan staging", true)}{button("pratinjau", "Pratinjau tanpa menulis")}{ready && button("selisih", "Cek selisih")}{masteran && pay && button("baca_form", "Baca hasil form B1")}{connected && manage && button("putuskan", "Putuskan Google")}</div>
      {problem && <Notice tone="buruk" live>{problem}</Notice>}{message && <Notice tone="info" live>{message}</Notice>}
      {preview && (preview.length ? <div className="overflow-hidden rounded-xl border border-line"><p className="border-b border-line bg-canvas px-4 py-2.5 text-sm font-semibold">{preview.length} baris dari maksimal 10 pekerjaan teratas. Belum ada yang ditulis.</p><ul className="max-h-96 divide-y divide-line overflow-y-auto text-sm">{preview.map((r) => <li key={r.tab + r.id} className="px-4 py-2.5"><span className="font-semibold">{r.tab}</span> <span className="text-body">({r.action})</span><span className="tabular block break-words text-body">{r.summary}</span></li>)}</ul></div> : <Notice tone="baik">Tidak ada yang antre.</Notice>)}
      {diff && (diff.length ? <ul className="divide-y divide-line rounded-xl border border-line text-sm">{diff.map((r, i) => <li key={i} className="px-4 py-2.5"><span className="tabular font-semibold">{r.code}</span> <span className="text-body">{r.problem}</span></li>)}</ul> : <Notice tone="baik">Staging sama dengan aplikasi.</Notice>)}
    </div>
  );
}
