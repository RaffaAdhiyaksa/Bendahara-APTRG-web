"use client";
import { ArrowLeftRight, ClipboardList, FileText, History, Home, LogOut, Menu, Plus, RefreshCcw, Settings, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { post } from "@/lib/client";
import { ROLE } from "@/lib/domain";
import { releasePush } from "./push";
import { cx, Logo } from "./ui";

const LINKS = [
  { href: "/bendahara", label: "Beranda", icon: Home }, { href: "/bendahara/pengajuan", label: "Pengajuan", icon: ClipboardList }, { href: "/bendahara/riwayat", label: "Riwayat", icon: History },
  { href: "/bendahara/catat", label: "Catat transaksi", icon: Plus }, { href: "/bendahara/kas", label: "Kas dan anggaran", icon: Wallet }, { href: "/bendahara/lpj", label: "LPJ", icon: FileText }, { href: "/bendahara/mutasi", label: "Mutasi bank", icon: ArrowLeftRight },
  { href: "/bendahara/integrasi", label: "Integrasi", icon: RefreshCcw }, { href: "/bendahara/pengaturan", label: "Pengaturan", icon: Settings },
];
/** Peran lihat saja tidak punya apa pun untuk dikerjakan di dua halaman ini. */
const linksFor = (role: string) => LINKS.filter((l) => role !== "LIHAT" || !["/bendahara/catat", "/bendahara/integrasi"].includes(l.href));
const active = (path: string, href: string) => (href === "/bendahara" ? path === href : path.startsWith(href));
// Muat penuh setelah keluar supaya tidak ada data bendahara tersisa di memori router.
const logout = async () => { await releasePush(true); await post("/api/keluar").catch(() => null); location.assign("/masuk"); };

export function Sidebar({ name, role }: { name: string; role: string }) {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-ink p-4 text-white lg:flex print:hidden">
      <Link href="/bendahara" className="mb-7 mt-1 px-2" aria-label="Beranda bendahara"><Logo className="h-7" /></Link>
      <nav aria-label="Bendahara" className="flex-1 space-y-1 overflow-y-auto">
        {linksFor(role).map((l) => <Link key={l.href} href={l.href} aria-current={active(path, l.href) ? "page" : undefined} className={cx("flex min-h-11 items-center gap-3 rounded-full px-4 text-sm font-medium transition-colors", active(path, l.href) ? "bg-white text-ink" : "text-white/80 hover:bg-white/10")}><l.icon size={18} aria-hidden />{l.label}</Link>)}
      </nav>
      <div className="border-t border-white/15 pt-3 text-sm"><p className="px-4 font-semibold">{name}</p><p className="px-4 text-white/70">{ROLE[role]}</p>
        <button type="button" onClick={logout} className="mt-2 flex min-h-11 w-full items-center gap-3 rounded-full px-4 text-white/80 hover:bg-white/10"><LogOut size={18} aria-hidden />Keluar</button></div>
    </aside>
  );
}
export function BottomNav() {
  const path = usePathname();
  const tabs = [...LINKS.slice(0, 3), { href: "/bendahara/lainnya", label: "Lainnya", icon: Menu }];
  const current = tabs.find((t) => active(path, t.href))?.href ?? (path.startsWith("/bendahara/transaksi") ? "/bendahara/pengajuan" : "/bendahara/lainnya");
  return (
    <nav aria-label="Bendahara" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 bg-ink pb-[env(safe-area-inset-bottom)] text-white lg:hidden print:hidden">
      {tabs.map((t) => <Link key={t.href} href={t.href} aria-current={current === t.href ? "page" : undefined} className={cx("flex h-16 flex-col items-center justify-center gap-1 border-t-[3px] text-xs font-medium", current === t.href ? "border-primary text-white" : "border-transparent text-white/75")}><t.icon size={20} aria-hidden />{t.label}</Link>)}
    </nav>
  );
}
export function MoreMenu({ role }: { role: string }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
      {linksFor(role).slice(3).map((l) => <li key={l.href}><Link href={l.href} className="flex min-h-14 items-center gap-3 px-4 font-semibold"><l.icon size={20} aria-hidden />{l.label}</Link></li>)}
      <li><button type="button" onClick={logout} className="flex min-h-14 w-full items-center gap-3 px-4 font-semibold text-primary-dark"><LogOut size={20} aria-hidden />Keluar</button></li>
    </ul>
  );
}
