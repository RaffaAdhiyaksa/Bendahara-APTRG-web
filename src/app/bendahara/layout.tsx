import type { Metadata } from "next";
import Link from "next/link";
import { StaffProvider } from "@/components/staff-client";
import { BottomNav, Sidebar } from "@/components/staff-nav";
import { Logo } from "@/components/ui";
import { requireStaffPage } from "@/server/staff";

export const metadata: Metadata = { title: { default: "Bendahara", template: "%s | APTRG Finance" }, manifest: "/bendahara.webmanifest", appleWebApp: { capable: true, title: "Bendahara" } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaffPage();
  return (
    <StaffProvider mfa={staff.mfa}>
      <div className="lg:flex">
        <Sidebar name={staff.name} role={staff.role} />
        <header className="flex h-14 items-center justify-between bg-ink px-4 text-white lg:hidden print:hidden"><Link href="/bendahara" aria-label="Beranda bendahara"><Logo className="h-6" /></Link><span className="truncate pl-3 text-sm text-white/80">{staff.name}</span></header>
        <main id="isi" className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-9 print:p-0"><div className="mx-auto max-w-6xl">{children}</div></main>
      </div>
      <BottomNav />
    </StaffProvider>
  );
}
