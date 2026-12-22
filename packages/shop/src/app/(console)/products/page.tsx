import { serverApi } from "../../../lib/shop.server";
import type { Bundle, Product, Shop } from "../../../lib/types";
import { ProductsBoard } from "../../../components/ProductsBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

export default async function Page({ searchParams }: { searchParams: Promise<{ shop?: string; bundle?: string }> }) {
  const { shop, bundle } = await searchParams;
  const shopId = Number(shop) || 0;
  const [shops, products, bundles] = await Promise.all([
    serverApi<Shop[]>("/shops"),
    serverApi<Product[]>(`/products?shopId=${shopId}`),
    serverApi<Bundle[]>(`/bundles?shopId=${shopId}`),
  ]);
  // The guide links here with ?bundle=new; the key restarts an open board.
  const startBundle = bundle === "new";
  return <ProductsBoard key={startBundle ? "new-bundle" : "board"} startBundle={startBundle} initialShops={shops} initialShopId={shopId} initialProducts={products} initialBundles={bundles} />;
}
