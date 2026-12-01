import { serverApi } from "../../../lib/shop.server";
import type { Shop } from "../../../lib/types";
import { ShopsBoard } from "../../../components/ShopsBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shops" };

export default async function Page() {
  const shops = await serverApi<Shop[]>("/shops");
  return <ShopsBoard initialShops={shops} />;
}
