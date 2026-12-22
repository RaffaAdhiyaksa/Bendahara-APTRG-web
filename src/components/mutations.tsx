"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { messageOf } from "@/lib/client";
import { guessMapping, type Mapping, mapRows, NONE, parseCsv } from "@/lib/csv";
import { rupiah, tanggal } from "@/lib/domain";
import { useRequest } from "./staff-client";
import { Button, Card, Field, Notice } from "./ui";
import { Spinner } from "./uploads";

const COLUMNS: [keyof Mapping, string][] = [["date", "Tanggal"], ["description", "Keterangan"], ["reference", "Referensi"], ["debit", "Uang keluar (debit)"], ["credit", "Uang masuk (kredit)"], ["amount", "Nominal satu kolom"], ["direction", "Penanda D/K"]];
export function ImportMutations() {
  const router = useRouter();
  const request = useRequest();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState("");
  const load = async (f: File) => {
    setProblem(""); setResult("");
    if (f.size > 2_000_000) return setProblem("Berkas CSV maksimal 2 MB.");
    const [header, ...rows] = parseCsv(await f.text());
    if (!header || header.length < 3 || !rows.length) return setProblem("CSV ini tidak terbaca. Pastikan baris pertamanya judul kolom.");
    setFile({ name: f.name.slice(-150), header, rows }); setMap(guessMapping(header));
  };
  const mapped = file && map ? mapRows(file.rows, map) : null;
  const send = async () => {
    setBusy(true); setProblem("");
    try {
      const { data: d } = await request<{ data: { rows: number; inserted: number; duplicates: number; matched: number } }>("/api/bendahara/aksi/importMutations", { p_file: file!.name, p_rows: mapped!.ok });
      setResult(`${d.inserted} mutasi baru masuk, ${d.matched} langsung cocok, ${d.duplicates} duplikat dilewati.`); setFile(null); router.refresh();
    } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Impor CSV" action={<Button variant={file ? "garis" : "utama"} onClick={() => input.current?.click()}>{file ? "Ganti berkas" : "Pilih berkas CSV"}</Button>}>
      <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="Berkas CSV mutasi" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ""; }} />
      {!file && !result && <p className="text-sm text-body">Unduh mutasi dari internet banking dalam format CSV. Mutasi hanya menjadi bukti rekonsiliasi dan tidak pernah mengubah kas. PDF dan foto belum didukung.</p>}
      {result && <Notice tone="baik" live>{result}</Notice>}
      {problem && <Notice tone="buruk" live>{problem}</Notice>}
      {file && map && mapped && (
        <div className="masuk space-y-5">
          <p className="text-sm font-semibold">{file.name}, {file.rows.length} baris</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{COLUMNS.map(([k, l]) => <Field key={k} label={l} id={`kolom-${k}`}><select id={`kolom-${k}`} className="control" value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}><option value={NONE}>Tidak ada</option>{file.header.map((h, i) => <option key={i} value={i}>{h || `Kolom ${i + 1}`}</option>)}</select></Field>)}</div>
          <div><h3 className="mb-2 text-sm font-bold">Pratinjau</h3>
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">{mapped.ok.slice(0, 6).map((r, i) => <li key={i} className="flex justify-between gap-3 px-3.5 py-2.5"><span className="min-w-0"><span className="tabular block">{tanggal(r.occurred_on)}</span><span className="line-clamp-1 text-body">{r.description || "Tanpa keterangan"}</span></span><span className="tabular shrink-0 font-semibold">{r.direction === "MASUK" ? "+" : "−"} {rupiah(r.amount)}</span></li>)}{!mapped.ok.length && <li className="p-4 text-body">Belum ada baris yang terbaca. Sesuaikan kolomnya.</li>}</ul></div>
          {mapped.bad.length > 0 && <Notice tone="tunggu" title={`${mapped.bad.length} baris tidak ikut diimpor`}>{mapped.bad.slice(0, 5).map((b) => `Baris ${b.line}: ${b.reason}`).join(". ")}{mapped.bad.length > 5 && ", dan lainnya."}</Notice>}
          <Button onClick={send} disabled={busy || !mapped.ok.length || mapped.ok.length > 2000}>{busy && <Spinner />}Impor {mapped.ok.length} mutasi</Button>
        </div>
      )}
    </Card>
  );
}

type Candidate = { id: string; label: string; date: string; amount: number; reference: string | null };
export function MatchButton({ id }: { id: string }) {
  const router = useRouter();
  const request = useRequest();
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<Candidate[] | null>(null);
  const [problem, setProblem] = useState("");
  const open = async () => { setList(null); setProblem(""); dialog.current?.showModal(); try { setList((await request<{ data: Candidate[] }>("/api/bendahara/aksi/mutationCandidates", { p_id: id })).data); } catch (e) { setProblem(messageOf(e)); } };
  const pick = async (target: string) => { try { await request("/api/bendahara/aksi/resolveMutation", { p_id: id, p_action: "COCOKKAN", p_target: target, p_note: "" }); dialog.current?.close(); router.refresh(); } catch (e) { setProblem(messageOf(e)); } };
  return (
    <>
      <Button variant="garis" onClick={open}>Cocokkan</Button>
      <dialog ref={dialog} aria-labelledby={`c-${id}`} className="max-h-[90dvh] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-6 backdrop:bg-black/60">
        <h2 id={`c-${id}`} className="text-xl font-bold">Pilih pasangannya</h2><p className="mb-4 mt-1 text-sm text-body">Nominal harus sama dan tanggalnya berjarak paling jauh 14 hari.</p>
        {problem && <Notice tone="buruk" live>{problem}</Notice>}
        {!list && !problem && <p role="status" className="flex items-center gap-2 text-sm"><Spinner />Mencari…</p>}
        {list && !list.length && <p className="text-sm">Tidak ada catatan yang cocok. Catat dulu transaksinya, atau abaikan mutasi ini dengan alasan.</p>}
        <ul className="space-y-2">{list?.map((c) => <li key={c.id}><button type="button" onClick={() => pick(c.id)} className="w-full rounded-xl border border-edge p-3.5 text-left hover:border-ink"><span className="block font-semibold">{c.label}</span><span className="tabular text-sm text-body">{tanggal(c.date)}, {rupiah(c.amount)}{c.reference && `, ref ${c.reference}`}</span></button></li>)}</ul>
        <div className="mt-5 flex justify-end"><Button variant="halus" onClick={() => dialog.current?.close()}>Tutup</Button></div>
      </dialog>
    </>
  );
}
