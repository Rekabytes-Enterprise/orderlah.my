import { serverApi } from "../../lib/shop.server";
import type { Overview } from "../../lib/types";
import { OverviewBoard } from "../../components/OverviewBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Overview" };

export default async function Page() {
  const data = await serverApi<Overview>("/overview");
  return <OverviewBoard initial={data} />;
}
