import { rm } from "../../../lib/format";
import { serverApi } from "../../../lib/admin.server";
import type { AdminProduct, AdminShop } from "../../../lib/types";
import { Empty, PageTitle } from "../../../components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

export default async function Page({ searchParams }: { searchParams: Promise<{ shopId?: string; q?: string }> }) {
  const sp = await searchParams;
  const shopId = /^\d{1,6}$/.test(sp.shopId ?? "") ? sp.shopId! : "";
  const q = (sp.q ?? "").slice(0, 80);
  const params = new URLSearchParams();
  if (shopId) params.set("shopId", shopId);
  if (q) params.set("q", q);
  const [products, shops] = await Promise.all([
    serverApi<AdminProduct[]>(`/products?${params.toString()}`),
    serverApi<AdminShop[]>("/shops"),
  ]);
  return (
    <>
      <PageTitle title="Products" subtitle={`${products.length} shown${products.length === 200 ? " (newest 200)" : ""}, newest first.`} />
      <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
        <select name="shopId" defaultValue={shopId} className="input w-auto">
          <option value="">All shops</option>
          {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input name="q" defaultValue={q} placeholder="product name" className="input w-56" maxLength={80} />
        <button className="btn-dark px-4">Filter</button>
        {(shopId || q) && <a href="/products" className="btn-ghost px-4">Clear</a>}
      </form>
      {products.length === 0 ? (
        <Empty title="No products match" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Product</th><th>Shop</th><th>Category</th><th className="text-right">Price</th><th className="text-center">On sale</th><th className="text-center">Featured</th></tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="font-bold">{p.name}</td>
                  <td>{p.shopName}</td>
                  <td className="text-mute">{p.categoryName ?? "—"}</td>
                  <td className="text-right font-bold">{rm(p.price)}</td>
                  <td className="text-center">
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${p.isAvailable ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {p.isAvailable ? "yes" : "sold out"}
                    </span>
                  </td>
                  <td className="text-center">{p.isFeatured ? <span className="font-bold text-brand-600">★</span> : <span className="text-mute">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
