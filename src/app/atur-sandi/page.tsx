import type { Metadata } from "next";
import { SetPassword } from "@/components/login";
import { Notice, PageTitle, PublicHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Atur Password", referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { token_hash, type } = await searchParams;
  const ok = token_hash && (type === "invite" || type === "recovery");
  return (<><PublicHeader /><main id="isi" className="mx-auto max-w-md px-4 pb-16 pt-10"><PageTitle sub="Buat password sendiri. Pengelola tidak bisa melihatnya.">Atur Password</PageTitle>{ok ? <SetPassword tokenHash={token_hash} type={type} /> : <Notice tone="buruk">Tautannya tidak lengkap. Minta tautan baru ke pengelola aplikasi.</Notice>}</main></>);
}
