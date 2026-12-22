import { NewSubmission } from "@/components/guest";
import { PublicHeader } from "@/components/ui";
import { publicConfig } from "@/server/public";

export default async function Page() {
  const c = await publicConfig();
  return (<><PublicHeader period={c.period} /><main id="isi" className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6"><NewSubmission teams={c.teams} latePolicy={c.latePolicy} /></main></>);
}
