import { notFound } from "next/navigation";
import { serverApi } from "../../../../lib/shop.server";
import type { Category, Shop } from "../../../../lib/types";
import { ShopEditorForm } from "../../../../components/ShopEditorForm";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === "new") return <ShopEditorForm isNew initialShop={null} initialCategories={[]} />;
  if (!/^\d+$/.test(id)) notFound();
  let shop: Shop;
  let categories: Category[];
  try {
    [shop, categories] = await Promise.all([
      serverApi<Shop>(`/shops/${id}`),
      serverApi<Category[]>(`/shops/${id}/categories`),
    ]);
  } catch {
    notFound();
  }
  return <ShopEditorForm id={Number(id)} initialShop={shop} initialCategories={categories} />;
}
