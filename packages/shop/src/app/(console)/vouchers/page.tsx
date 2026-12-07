import { serverApi } from "../../../lib/shop.server";
import type { Shop, Voucher } from "../../../lib/types";
import { VouchersBoard } from "../../../components/VouchersBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vouchers" };

export default async function Page() {
  const [shops, vouchers] = await Promise.all([
    serverApi<Shop[]>("/shops"),
    serverApi<Voucher[]>("/vouchers"),
  ]);
  return <VouchersBoard initialShops={shops} initialList={vouchers} />;
}
