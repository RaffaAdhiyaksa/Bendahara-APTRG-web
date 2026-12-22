import type { Metadata } from "next";
import { TrackStatus } from "@/components/guest";
import { PublicHeader } from "@/components/ui";
import { deviceStatuses } from "@/server/device";
import { publicConfig } from "@/server/public";

export const metadata: Metadata = { title: "Cek Status" };
export default async function Page() {
  const [c, mine] = await Promise.all([publicConfig(), deviceStatuses()]);
  return (<><PublicHeader period={c.period} /><main id="isi" className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6"><TrackStatus teams={c.teams} latePolicy={c.latePolicy} mine={mine} /></main></>);
}
