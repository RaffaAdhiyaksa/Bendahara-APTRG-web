"use client";
import Link from "next/link";
import { useState } from "react";
import { rupiah } from "@/lib/domain";
import { useRequest } from "./staff-client";
import { STORED, SubmissionForm, type SubmitResult, type Team } from "./submission-form";
import { Button, buttonClass, Card, Notice } from "./ui";

export function RecordTransaction({ teams, latePolicy, nota }: { teams: Team[]; latePolicy: string | null; nota: boolean }) {
  const request = useRequest();
  const [done, setDone] = useState<SubmitResult | null>(null);
  const [round, setRound] = useState(0);
  const saved = done?.receipt;
  if (saved) return (
    <Card title={`${saved.code} tersimpan`} className="masuk max-w-xl">
      {done.stored && <div className="mb-4"><Notice tone="tunggu">{STORED}</Notice></div>}
      <p className="tabular mb-4 font-display text-3xl font-bold">{rupiah(saved.total)}</p>
      {saved.payment_status === "PERLU_REKONSILIASI" && <div className="mb-4"><Notice tone="tunggu">Datanya meragukan, jadi belum mengurangi kas. Buka detailnya untuk rekonsiliasi.</Notice></div>}
      <div className="flex flex-wrap gap-2"><Link href={`/bendahara/transaksi/${saved.id}`} className={buttonClass()}>Buka detail</Link><Button variant="garis" onClick={() => { setDone(null); setRound(round + 1); }}>Catat lagi</Button></div>
    </Card>
  );
  return <SubmissionForm key={round} mode="staf" teams={teams} latePolicy={latePolicy} nota={nota} request={request} onDone={(r) => { setDone(r); window.scrollTo({ top: 0 }); }} />;
}
