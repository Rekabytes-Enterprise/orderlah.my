import { serverApi } from "../../../lib/shop.server";
import type { Order, Shop } from "../../../lib/types";
import { OrdersBoard } from "../../../components/OrdersBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orders" };

export default async function Page() {
  const [shops, orders] = await Promise.all([
    serverApi<Shop[]>("/shops"),
    serverApi<Order[]>("/orders?status=active&shopId=0"),
  ]);
  return <OrdersBoard initialShops={shops} initialOrders={orders} />;
}
