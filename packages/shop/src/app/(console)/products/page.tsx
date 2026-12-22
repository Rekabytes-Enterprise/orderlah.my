import { serverApi } from "../../../lib/shop.server";
import type { Bundle, Product, Shop } from "../../../lib/types";
import { ProductsBoard } from "../../../components/ProductsBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

export default async function Page({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const { shop } = await searchParams;
  const shopId = Number(shop) || 0;
  const [shops, products, bundles] = await Promise.all([
    serverApi<Shop[]>("/shops"),
    serverApi<Product[]>(`/products?shopId=${shopId}`),
    serverApi<Bundle[]>(`/bundles?shopId=${shopId}`),
  ]);
  return <ProductsBoard initialShops={shops} initialShopId={shopId} initialProducts={products} initialBundles={bundles} />;
}
