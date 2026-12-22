"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "./ui";

export function CopyButton({ text, label, variant = "garis" }: { text: string; label: string; variant?: "garis" | "halus" }) {
  const [state, setState] = useState<"" | "ok" | "gagal">("");
  return (
    <Button variant={variant} onClick={async () => { try { await navigator.clipboard.writeText(text); setState("ok"); } catch { setState("gagal"); } setTimeout(() => setState(""), 2500); }}>
      {state === "ok" ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}<span aria-live="polite">{state === "ok" ? "Tersalin" : state === "gagal" ? "Gagal, salin manual" : label}</span>
    </Button>
  );
}
