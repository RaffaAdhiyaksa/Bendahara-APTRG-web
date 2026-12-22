import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login";
import { PageTitle, PublicHeader } from "@/components/ui";
import { getStaff } from "@/server/staff";

export const metadata: Metadata = { title: "Masuk Bendahara" };
export default async function Page({ searchParams }: { searchParams: Promise<{ lanjut?: string | string[] }> }) {
  // Hanya halaman bendahara di situs ini, supaya link masuk tidak bisa dipakai mengalihkan ke tempat lain.
  const { lanjut } = await searchParams;
  const next = typeof lanjut === "string" && /^\/bendahara(?:[/?][\w\-/?=&%.]*)?$/.test(lanjut) ? lanjut : "/bendahara";
  if (await getStaff()) redirect(next);
  return (<><PublicHeader /><main id="isi" className="mx-auto max-w-md px-4 pb-16 pt-10"><PageTitle sub="Khusus bendahara APTRG. Akun dibuat lewat undangan.">Masuk Bendahara</PageTitle><LoginForm next={next} /></main></>);
}
