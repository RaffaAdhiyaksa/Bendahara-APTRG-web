import type { Metadata } from "next";
import { RecordTransaction } from "@/components/record";
import { Notice, PageTitle } from "@/components/ui";
import { publicConfig } from "@/server/public";
import { requireStaffPage } from "@/server/staff";

export const metadata: Metadata = { title: "Catat transaksi" };
export default async function Page() {
  const staff = await requireStaffPage();
  const c = await publicConfig();
  return (<><PageTitle sub="Aplikasi mengecek catatan serupa sebelum menyimpan, supaya tidak tercatat dua kali.">Catat transaksi</PageTitle>{staff.permissions.includes("catat") ? <RecordTransaction teams={c.teams} latePolicy={c.latePolicy} nota={c.nota} /> : <Notice tone="tunggu">Akunmu tidak punya hak mencatat transaksi.</Notice>}</>);
}
