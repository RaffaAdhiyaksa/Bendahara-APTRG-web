"use client";
import type { ComponentProps } from "react";
import { number } from "@/lib/domain";

/** Rupiah bulat. Yang diketik hanya angka; titik ribuan ditambahkan otomatis. */
export function MoneyInput({ value, onChange, ...p }: Omit<ComponentProps<"input">, "value" | "onChange"> & { value: number | undefined; onChange: (v: number | undefined) => void }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body" aria-hidden>Rp</span>
      <input {...p} inputMode="numeric" autoComplete="off" className="control tabular pl-10" value={value === undefined ? "" : number(value)}
        onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 13); onChange(d ? Number(d) : undefined); }} />
    </span>
  );
}
