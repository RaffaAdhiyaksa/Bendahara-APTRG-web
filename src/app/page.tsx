import { NewSubmission } from "@/components/guest";
import { PublicHeader } from "@/components/ui";
import { deviceStatuses, savedProfile } from "@/server/device";
import { publicConfig } from "@/server/public";

export default async function Page() {
  const [c, saved, mine] = await Promise.all([publicConfig(), savedProfile(), deviceStatuses()]);
  const revise = mine.filter((s) => s.review_status === "PERLU_REVISI").length;
  const active = revise + mine.filter((s) => s.review_status === "MENUNGGU" || (s.review_status === "DISETUJUI" && !["DIBAYAR", "DIBATALKAN"].includes(s.payment_status))).length;
  return (<><PublicHeader period={c.period} /><main id="isi" className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6"><NewSubmission teams={c.teams} latePolicy={c.latePolicy} saved={saved} open={{ active, revise }} /></main></>);
}
