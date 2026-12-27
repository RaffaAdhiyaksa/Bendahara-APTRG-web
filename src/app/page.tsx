import { NewSubmission } from "@/components/guest";
import { PublicHeader } from "@/components/ui";
import { deviceStatuses, savedProfile } from "@/server/device";
import { publicConfig } from "@/server/public";
import { pushKey } from "@/server/push";

export default async function Page() {
  const [c, saved, mine] = await Promise.all([publicConfig(), savedProfile(), deviceStatuses()]);
  return (<><PublicHeader period={c.period} /><main id="isi" className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6"><NewSubmission teams={c.teams} latePolicy={c.latePolicy} nota={c.nota} saved={saved} mine={mine} pushKey={pushKey()} /></main></>);
}
