import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login";
import { PageTitle, PublicHeader } from "@/components/ui";
import { getStaff } from "@/server/staff";

export const metadata: Metadata = { title: "Masuk Bendahara" };
export default async function Page() {
  if (await getStaff()) redirect("/bendahara");
  return (<><PublicHeader /><main id="isi" className="mx-auto max-w-md px-4 pb-16 pt-10"><PageTitle sub="Khusus bendahara APTRG. Akun dibuat lewat undangan.">Masuk Bendahara</PageTitle><LoginForm /></main></>);
}
