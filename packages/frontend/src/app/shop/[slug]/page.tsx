import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getShop } from "../../../lib/server";
import { ShopView } from "../../../components/ShopView";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ item?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await getShop((await params).slug);
  return shop ? { title: shop.name, description: shop.tagline } : { title: "Cafe not found" };
}

export default async function ShopPage({ params, searchParams }: Props) {
  const [{ slug }, { item }] = await Promise.all([params, searchParams]);
  const shop = await getShop(slug);
  if (!shop) notFound();
  return <ShopView shop={shop} initialItem={item ? Number(item) : null} />;
}
