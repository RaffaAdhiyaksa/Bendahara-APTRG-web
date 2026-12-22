"use client";
import { useState } from "react";
import { messageOf, post } from "@/lib/client";
import { Button, Card, Field, Notice } from "./ui";
import { Spinner } from "./uploads";

export function LoginForm({ next = "/bendahara" }: { next?: string }) {
  const [d, set] = useState({ username: "", password: "" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    try { await post("/api/masuk", d); location.assign(next); } catch (e) { setError(messageOf(e)); setBusy(false); }
  };
  return (
    <Card>
      <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <Field label="Username" id="username"><input id="username" className="control" autoComplete="username" autoCapitalize="none" spellCheck={false} value={d.username} onChange={(e) => set({ ...d, username: e.target.value })} /></Field>
        <Field label="Password" id="password"><input id="password" type={show ? "text" : "password"} className="control" autoComplete="current-password" value={d.password} onChange={(e) => set({ ...d, password: e.target.value })} /></Field>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-primary" checked={show} onChange={(e) => setShow(e.target.checked)} />Tampilkan password</label>
        {error && <Notice tone="buruk" live>{error}</Notice>}
        <Button type="submit" className="w-full" disabled={busy || !d.username || !d.password}>{busy ? <><Spinner />Memeriksa…</> : "Masuk"}</Button>
      </form>
    </Card>
  );
}
export function SetPassword({ tokenHash, type }: { tokenHash: string; type: "invite" | "recovery" }) {
  const [a, setA] = useState(""), [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    if (a.length < 12) return setError("Password minimal 12 karakter.");
    if (a !== b) return setError("Kedua password belum sama.");
    setBusy(true); setError("");
    try { await post("/api/sandi", { token_hash: tokenHash, type, password: a }); location.assign("/bendahara"); } catch (e) { setError(messageOf(e)); setBusy(false); }
  };
  return (
    <Card>
      <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <Field label="Password baru" id="p1" hint="Minimal 12 karakter."><input id="p1" type="password" autoComplete="new-password" className="control" value={a} onChange={(e) => setA(e.target.value)} /></Field>
        <Field label="Ulangi password" id="p2"><input id="p2" type="password" autoComplete="new-password" className="control" value={b} onChange={(e) => setB(e.target.value)} /></Field>
        {error && <Notice tone="buruk" live>{error}</Notice>}
        <Button type="submit" className="w-full" disabled={busy}>Simpan dan masuk</Button>
      </form>
    </Card>
  );
}
