"use client";
import { ChevronDown } from "lucide-react";
import { type Ref, useEffect, useRef, useState } from "react";
import { BANKS } from "@/lib/banks";
import { cx } from "./ui";

const ALL = BANKS.flatMap((g) => g.names);
/**
 * Dropdown yang bisa dicari. Dibuat sendiri karena <datalist> di iPhone hanya muncul sebagai saran di atas keyboard.
 * Teks bebas tetap diterima, jadi bank yang belum ada di daftar tidak menghalangi pengajuan.
 */
export function BankInput({ value, onChange, onBlur, inputRef, name, id, ...aria }: {
  value: string; onChange: (v: string) => void; onBlur: () => void; inputRef: Ref<HTMLInputElement>; name: string; id: string; "aria-invalid"?: boolean; "aria-describedby"?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  // Nama yang sudah dipilih tidak menyaring, supaya daftar lengkap muncul lagi saat ingin mengganti.
  const groups = !q || ALL.some((b) => b.toLowerCase() === q) ? BANKS : BANKS.map((g) => ({ ...g, names: g.names.filter((b) => b.toLowerCase().includes(q)) })).filter((g) => g.names.length);
  const shown = groups.flatMap((g) => g.names);
  const option = (b: string) => `${id}-pilihan-${ALL.indexOf(b)}`;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const show = () => { setOpen(true); setActive(-1); };
  const choose = (b: string) => { onChange(b); setOpen(false); };
  const move = (n: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, n));
    setActive(next);
    document.getElementById(option(shown[next]!))?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div ref={box} className="relative" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input {...aria} ref={inputRef} id={id} name={name} type="text" role="combobox" aria-expanded={open} aria-controls={`${id}-daftar`} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? option(shown[active]!) : undefined}
        autoComplete="off" placeholder="Pilih atau ketik" className="control pr-12" value={value} onBlur={onBlur} onClick={show}
        onChange={(e) => { onChange(e.target.value); show(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) show(); else if (shown.length) move(active + (e.key === "ArrowDown" ? 1 : -1)); }
          else if (e.key === "Enter" && open && active >= 0) { e.preventDefault(); choose(shown[active]!); }
          else if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); }
        }} />
      <button type="button" tabIndex={-1} aria-label="Buka daftar pilihan" onClick={() => (open ? setOpen(false) : show())} className="absolute right-0.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center"><ChevronDown size={20} aria-hidden className={cx("transition-transform", open && "rotate-180")} /></button>
      <div id={`${id}-daftar`} role="listbox" aria-label="Pilihan" hidden={!open || !shown.length} onMouseDown={(e) => e.preventDefault()} className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-edge bg-surface py-1 shadow-lg">
        {groups.map((g) => (
          <div key={g.group} role="group" aria-label={g.group}>
            <p aria-hidden className="px-4 pb-1 pt-2.5 text-xs font-semibold text-body">{g.group}</p>
            {g.names.map((b) => <div key={b} id={option(b)} role="option" aria-selected={b === value} onClick={() => choose(b)} className={cx("flex min-h-11 cursor-pointer items-center px-4 py-2 hover:bg-canvas", shown[active] === b && "bg-canvas", b === value && "font-semibold")}>{b}</div>)}
          </div>
        ))}
      </div>
      {open && !shown.length && <p role="status" className="mt-1.5 text-sm text-body">Tidak ada di daftar, tapi nama yang kamu ketik tetap bisa dipakai.</p>}
    </div>
  );
}
