import { MoreMenu } from "@/components/staff-nav";
import { PageTitle } from "@/components/ui";
import { requireStaffPage } from "@/server/staff";

export default async function Page() { return (<><PageTitle>Lainnya</PageTitle><MoreMenu role={(await requireStaffPage()).role} /></>); }
