import { AlertTriangle, CheckCircle2, Clock, Info, type LucideIcon, MinusCircle, XCircle } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { Tone } from "@/lib/domain";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const variants = {
  utama: "bg-primary text-white hover:bg-primary-dark", gelap: "bg-ink text-white hover:bg-[#333]",
  garis: "border border-edge bg-surface text-ink hover:border-ink", halus: "text-ink hover:bg-black/5", bahaya: "border border-primary bg-surface text-primary-dark hover:bg-primary-light",
};
type Variant = keyof typeof variants;
export const buttonClass = (variant: Variant = "utama", extra = "") =>
  cx("inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-center text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50", variants[variant], extra);
export function Button({ variant, className, type = "button", ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type={type} className={buttonClass(variant, className)} {...p} />;
}

const tones: Record<Tone, [string, LucideIcon]> = {
  netral: ["bg-[#ededed] text-[#3d3d3d]", MinusCircle], tunggu: ["bg-wait-bg text-wait", Clock], baik: ["bg-good-bg text-good", CheckCircle2],
  buruk: ["bg-primary-light text-primary-dark", XCircle], info: ["bg-info-bg text-info", Info],
};
export function Badge({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: LucideIcon }) {
  const [style, Default] = tones[tone];
  const Icon = icon ?? Default;
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", style)}><Icon size={14} aria-hidden />{children}</span>;
}
export const LateBadge = () => <Badge tone="tunggu" icon={AlertTriangle}>Terlambat</Badge>;

export function Notice({ tone = "info", title, children, live }: { tone?: Tone; title?: string; children?: ReactNode; live?: boolean }) {
  const [style, Icon] = tones[tone];
  return (
    <div role={live ? "alert" : undefined} className={cx("flex gap-3 rounded-xl px-4 py-3 text-sm leading-relaxed", style)}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">{title && <p className="font-semibold">{title}</p>}{children}</div>
    </div>
  );
}

/** Pesan gagal beserta jalan keluarnya. */
export function Problem({ error, children }: { error: { code: string; message: string }; children?: ReactNode }) {
  return <Notice tone="buruk" live>{error.message}{children}{error.code === "BELUM_MASUK" && <a href="/masuk" target="_blank" rel="noopener" className="flex min-h-11 w-fit items-center font-semibold underline underline-offset-4">Masuk lagi di tab baru</a>}</Notice>;
}

export function Field({ label, id, error, hint, optional, children }: { label: string; id: string; error?: string; hint?: ReactNode; optional?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}{optional && <span className="font-normal text-body"> (opsional)</span>}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-body">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-primary-dark"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
    </div>
  );
}
/** Hubungkan input dengan pesan galat dan petunjuknya. */
export const describe = (id: string, error?: string, hint?: boolean) => ({ id, "aria-invalid": !!error, "aria-describedby": cx(hint && `${id}-hint`, error && `${id}-error`) || undefined });

export function Card({ title, action, children, className, id }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("rounded-2xl border border-line bg-surface p-4 sm:p-6", className)}>
      {(title || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">{title && <h2 className="text-lg font-bold">{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="px-4 py-10 text-center"><p className="font-semibold">{title}</p>{children && <div className="mt-1 text-sm text-body">{children}</div>}</div>;
}
export function PageTitle({ children, sub, action }: { children: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl font-bold sm:text-3xl">{children}</h1><div className="mt-2.5 h-1 w-14 bg-primary" aria-hidden />{sub && <p className="mt-3 max-w-2xl text-body">{sub}</p>}</div>
      {action}
    </div>
  );
}
export function Logo({ className = "h-7" }: { className?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <Image src="/images/logo-telkom-putih.png" alt="Telkom University" width={131} height={160} className={cx("w-auto", className)} priority />
      <span className="h-6 w-px bg-white/30" aria-hidden />
      <Image src="/images/logo-aptrg-tulisan.png" alt="APTRG" width={532} height={120} className={cx("w-auto", className)} priority />
    </span>
  );
}
export function PublicHeader({ period }: { period?: string }) {
  const item = "inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold transition-colors sm:px-4";
  return (
    <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 rounded-full bg-ink pl-4 pr-1.5 text-white shadow-[0_10px_30px_-14px_rgba(0,0,0,.6)]">
        <Link href="/" aria-label="APTRG Finance, ajukan pembelian" className="inline-flex min-h-11 items-center"><Logo className="h-5 min-[400px]:h-6 sm:h-7" /></Link>
        {period && <span className="tabular hidden text-sm text-white/75 md:block">Periode {period}</span>}
        <nav aria-label="Utama" className="flex items-center gap-1">
          <Link href="/status" className={cx(item, "text-white/90 hover:bg-white/10")}>Cek Status</Link>
          <Link href="/masuk" className={cx(item, "hover:bg-white/15")}><span className="sr-only sm:not-sr-only">Masuk </span>Bendahara</Link>
        </nav>
      </div>
    </header>
  );
}
