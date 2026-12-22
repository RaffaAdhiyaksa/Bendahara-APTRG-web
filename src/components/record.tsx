"use client";
import Link from "next/link";
import { useState } from "react";
import { rupiah } from "@/lib/domain";
import { useRequest } from "./staff-client";
import { SubmissionForm, type SubmitResult, type Team } from "./submission-form";
import { Button, buttonClass, Card, Notice } from "./ui";

export function RecordTransaction({ teams, latePolicy }: { teams: Team[]; latePolicy: string | null }) {
  const request = useRequest();
  const [saved, setSaved] = useState<(SubmitResult["receipt"] & { id: string }) | null>(null);
  const [round, setRound] = useState(0);
  if (saved) return (
    <Card title={`${saved.code} tersimpan`} className="masuk max-w-xl">
      <p className="tabular mb-4 font-display text-3xl font-bold">{rupiah(saved.total)}</p>
      {saved.payment_status === "PERLU_REKONSILIASI" && <div className="mb-4"><Notice tone="tunggu">Datanya meragukan, jadi belum mengurangi kas. Buka detailnya untuk rekonsiliasi.</Notice></div>}
      <div className="flex flex-wrap gap-2"><Link href={`/bendahara/transaksi/${saved.id}`} className={buttonClass()}>Buka detail</Link><Button variant="garis" onClick={() => { setSaved(null); setRound(round + 1); }}>Catat lagi</Button></div>
    </Card>
  );
  return <SubmissionForm key={round} mode="staf" teams={teams} latePolicy={latePolicy} request={request} onDone={(s) => { setSaved(s.result.receipt as never); window.scrollTo({ top: 0 }); }} />;
}
