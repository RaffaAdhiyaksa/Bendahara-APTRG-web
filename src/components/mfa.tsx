"use client";
import { useState } from "react";
import { messageOf, post } from "@/lib/client";
import { Badge, Button, Field, Notice } from "./ui";

export function MfaSetup({ state }: { state: string }) {
  const [setup, setSetup] = useState<{ factor_id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setProblem(""); try { await fn(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
  if (state !== "tidak_ada") return <p className="flex flex-wrap items-center gap-3 text-sm"><Badge tone="baik">Aktif</Badge>Tindakan sensitif di akun ini meminta kode autentikator.</p>;
  return (
    <div className="space-y-4 text-sm">
      <p>Pasang aplikasi autentikator untuk melindungi pembayaran, jurnal pembalik, saldo awal, dan pengaturan.</p>
      {!setup && <Button disabled={busy} onClick={() => run(async () => setSetup(await post("/api/mfa/daftar")))}>Aktifkan MFA</Button>}
      {setup && (
        <form className="masuk space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await post("/api/mfa/verifikasi", { code, factor_id: setup.factor_id }); location.reload(); }); }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR data URL */}
          <img src={setup.qr} alt="Kode QR untuk aplikasi autentikator" className="h-48 w-48 rounded-xl border border-line bg-white p-2" />
          <p>Tidak bisa memindai? Masukkan kunci ini: <code className="break-all font-semibold">{setup.secret}</code></p>
          <div className="max-w-60"><Field label="Kode 6 angka" id="mfa-baru"><input id="mfa-baru" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="control tabular" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field></div>
          <Button type="submit" disabled={busy || code.length !== 6}>Verifikasi dan aktifkan</Button>
        </form>
      )}
      {problem && <Notice tone="buruk" live>{problem}</Notice>}
    </div>
  );
}
