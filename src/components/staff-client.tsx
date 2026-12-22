"use client";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useId, useMemo, useRef, useState } from "react";
import { ApiError, messageOf, post } from "@/lib/client";
import { MoneyInput } from "./money";
import { Button, buttonClass, Field, Notice } from "./ui";
import { Spinner } from "./uploads";

type Request = typeof post;
const RequestContext = createContext<Request>(post);
/** POST untuk bendahara. Bila server meminta MFA, kodenya diminta di tempat lalu permintaan diulang. */
export const useRequest = () => useContext(RequestContext);

export function StaffProvider({ mfa, children }: { mfa: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<{ ok: () => void; no: (e: Error) => void } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useCallback<Request>(async (url, body, timeout) => {
    try { return await post(url, body, timeout); } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "BUTUH_MFA") throw e;
      if (mfa === "tidak_ada") throw new ApiError("BUTUH_MFA", "Tindakan ini butuh MFA. Aktifkan dulu di Pengaturan.");
      setCode(""); setError("");
      await new Promise<void>((ok, no) => { pending.current = { ok, no }; dialog.current?.showModal(); });
      return post(url, body, timeout);
    }
  }, [mfa]);
  const verify = async () => {
    setBusy(true); setError("");
    try { await post("/api/mfa/verifikasi", { code }); pending.current?.ok(); pending.current = null; dialog.current?.close(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  return (
    <RequestContext value={request}>
      {children}
      <dialog ref={dialog} aria-labelledby="mfa-judul" onClose={() => { pending.current?.no(new ApiError("BUTUH_MFA", "Verifikasi MFA dibatalkan.")); pending.current = null; }} className="w-[min(24rem,calc(100vw-2rem))] rounded-2xl p-6 backdrop:bg-black/60">
        <h2 id="mfa-judul" className="text-xl font-bold">Verifikasi kode</h2>
        <p className="mb-4 mt-1 text-sm text-body">Buka aplikasi autentikator dan masukkan 6 angka untuk APTRG Finance.</p>
        <form onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          <Field label="Kode autentikator" id="mfa-kode" error={error}><input id="mfa-kode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="control tabular text-center text-xl tracking-[.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
          <div className="mt-5 flex justify-end gap-2"><Button variant="halus" onClick={() => dialog.current?.close()}>Batal</Button><Button type="submit" disabled={busy || code.length !== 6}>Verifikasi</Button></div>
        </form>
      </dialog>
    </RequestContext>
  );
}

type Value = string | number | boolean | undefined;
export type FieldDef = {
  name: string; label: string; type?: "text" | "textarea" | "money" | "number" | "date" | "select" | "checkbox"; value?: Value; hint?: string; optional?: boolean; max?: string;
  options?: { value: string; label: string }[]; /** Kalimat siap pakai untuk textarea; tetap bisa diubah. */ templates?: string[];
};
/** Tombol yang membuka dialog, menjalankan satu tindakan bendahara, lalu memuat ulang data halaman. */
export function ActionDialog({ action, label, title, description, fields = [], args = {}, wrap, withId, submit = "Simpan", variant = "garis", className, icon }: {
  action: string; label: ReactNode; title: string; description?: ReactNode; fields?: FieldDef[]; args?: Record<string, unknown>; wrap?: string; withId?: boolean; submit?: string;
  variant?: Parameters<typeof buttonClass>[0]; className?: string; icon?: ReactNode;
}) {
  const uid = useId();
  const router = useRouter();
  const request = useRequest();
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = useMemo(() => Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === "checkbox" ? false : f.type === "money" || f.type === "number" ? undefined : f.type === "select" ? f.options?.[0]?.value : "")])) as Record<string, Value>, [fields]);
  const [values, setValues] = useState(initial);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useRef("");
  const open = () => { setValues(initial); setProblem(null); id.current = crypto.randomUUID(); dialog.current?.showModal(); };
  const run = async () => {
    setBusy(true); setProblem(null);
    const filled = Object.fromEntries(fields.map((f) => [f.name, values[f.name] ?? null]));
    const body = { ...args, ...filled, ...(withId ? { id: id.current } : {}) };
    try {
      await request(`/api/bendahara/aksi/${action}`, wrap ? { [wrap]: body } : body);
      dialog.current?.close();
      router.refresh();
    } catch (e) { setProblem(e instanceof ApiError ? e : new ApiError("GAGAL", messageOf(e))); } finally { setBusy(false); }
  };
  const errorFor = (n: string) => problem?.fields.find((f) => f.path === n || f.path === `${wrap}.${n}`)?.message;
  return (
    <>
      <Button variant={variant} className={className} onClick={open}>{icon}{label}</Button>
      <dialog ref={dialog} aria-labelledby={`${uid}-judul`} className="max-h-[90dvh] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-6 backdrop:bg-black/60">
        <h2 id={`${uid}-judul`} className="text-xl font-bold">{title}</h2>
        {description && <div className="mt-1.5 text-sm text-body">{description}</div>}
        <form noValidate className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          {fields.map((f) => {
            const fid = `${uid}-${f.name}`, error = errorFor(f.name), set = (v: Value) => setValues((s) => ({ ...s, [f.name]: v }));
            const common = { id: fid, "aria-invalid": !!error, "aria-describedby": error ? `${fid}-error` : f.hint ? `${fid}-hint` : undefined };
            if (f.type === "checkbox") return <label key={f.name} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-primary" checked={!!values[f.name]} onChange={(e) => set(e.target.checked)} />{f.label}</label>;
            return (
              <Field key={f.name} label={f.label} id={fid} error={error} hint={f.hint} optional={f.optional}>
                {f.type === "money" ? <MoneyInput {...common} value={values[f.name] as number | undefined} onChange={set} />
                  : f.type === "textarea" ? <>
                    {f.templates && <div className="mb-2 flex flex-wrap gap-2">{f.templates.map((t) => <button key={t} type="button" onClick={() => { const now = String(values[f.name] ?? "").trim(); if (!now.includes(t)) set(now ? `${now} ${t}` : t); }} className="min-h-11 rounded-full border border-edge px-3.5 text-left text-sm hover:border-ink">{t}</button>)}</div>}
                    <textarea rows={3} className="control" {...common} value={String(values[f.name] ?? "")} onChange={(e) => set(e.target.value)} /></>
                  : f.type === "select" ? <select className="control" {...common} value={String(values[f.name] ?? "")} onChange={(e) => set(e.target.value)}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                  : f.type === "number" ? <input type="number" className="control tabular" {...common} value={values[f.name] === undefined ? "" : Number(values[f.name])} onChange={(e) => set(e.target.value === "" ? undefined : Number(e.target.value))} />
                  : <input type={f.type ?? "text"} max={f.max} className="control" {...common} value={String(values[f.name] ?? "")} onChange={(e) => set(e.target.value)} />}
              </Field>
            );
          })}
          {problem && !problem.fields.some((f) => fields.some((d) => f.path.endsWith(d.name))) && <Notice tone="buruk" live>{problem.message}</Notice>}
          <div className="flex flex-wrap justify-end gap-2 pt-1"><Button variant="halus" onClick={() => dialog.current?.close()}>Batal</Button><Button type="submit" variant={variant === "bahaya" ? "bahaya" : "utama"} disabled={busy}>{busy && <Spinner />}{submit}</Button></div>
        </form>
      </dialog>
    </>
  );
}
