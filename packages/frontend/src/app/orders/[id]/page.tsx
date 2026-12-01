import { notFound } from "next/navigation";
import { getOrder } from "../../../lib/server";
import { OrderTracker } from "../../../components/OrderTracker";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ placed?: string }>;
}) {
  const { id } = await params;
  const order = await getOrder(decodeURIComponent(id));
  if (!order) notFound();
  const placed = (await searchParams).placed === "1";
  return <OrderTracker initial={order} placed={placed} />;
}
