"use client";
import { type FormEvent, type ReactNode, useState } from "react";
import { messageOf, post, useReady } from "@/lib/client";
import { Button, Card, Field, Notice } from "./ui";
import { Spinner } from "./uploads";

/** Isiannya dibaca saat dikirim, bukan saat diketik, supaya password yang diisikan browser atau pengelola password ikut terbaca. */
function AuthForm({ submit, label, waiting, children }: { submit: (d: Record<string, string>) => Promise<string | void>; label: string; waiting: string; children: ReactNode }) {
  const ready = useReady();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true); setError("");
    try { const refused = await submit(d); if (refused) { setError(refused); setBusy(false); } } catch (x) { setError(messageOf(x)); setBusy(false); }
  };
  return (
    <Card>
      <form method="post" noValidate className="space-y-5" onSubmit={run}>
        {children}
        {error && <Notice tone="buruk" live>{error}</Notice>}
        <Button type="submit" className="w-full" disabled={busy || !ready}>{busy ? <><Spinner />{waiting}</> : label}</Button>
      </form>
    </Card>
  );
}

export function LoginForm({ next = "/bendahara" }: { next?: string }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <AuthForm label="Masuk" waiting="Memeriksa…" submit={async ({ username, password }) => {
        if (!username?.trim() || !password) return "Isi username dan password dulu.";
        await post("/api/masuk", { username, password });
        location.assign(next);
      }}>
        <Field label="Username" id="username"><input id="username" name="username" className="control" autoComplete="username" autoCapitalize="none" spellCheck={false} /></Field>
        <Field label="Password" id="password"><input id="password" name="password" type={show ? "text" : "password"} className="control" autoComplete="current-password" /></Field>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-primary" checked={show} onChange={(e) => setShow(e.target.checked)} />Tampilkan password</label>
      </AuthForm>
      <p className="mt-4 text-center text-sm text-body">Lupa password? Minta tautan baru ke pengelola web ini.</p>
    </>
  );
}
export function SetPassword({ tokenHash, type }: { tokenHash: string; type: "invite" | "recovery" }) {
  return (
    <AuthForm label="Simpan dan masuk" waiting="Menyimpan…" submit={async ({ p1 = "", p2 }) => {
      if (p1.length < 12) return "Password minimal 12 karakter.";
      if (p1 !== p2) return "Kedua password belum sama.";
      await post("/api/sandi", { token_hash: tokenHash, type, password: p1 });
      location.assign("/bendahara");
    }}>
      <Field label="Password baru" id="p1" hint="Minimal 12 karakter."><input id="p1" name="p1" type="password" autoComplete="new-password" className="control" /></Field>
      <Field label="Ulangi password" id="p2"><input id="p2" name="p2" type="password" autoComplete="new-password" className="control" /></Field>
    </AuthForm>
  );
}
