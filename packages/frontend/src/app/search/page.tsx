import type { Metadata } from "next";
import { getProducts, getShops } from "../../lib/server";
import { SearchBox } from "../../components/SearchBox";
import { ShopCard } from "../../components/ShopCard";
import { ProductTile } from "../../components/ProductTile";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").slice(0, 80);
  const [shops, products] = await Promise.all([getShops(q), q ? getProducts({ q, limit: 30 }) : Promise.resolve([])]);
  return (
    <main className="mx-auto max-w-6xl px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-28 md:px-6 md:pt-8">
      <SearchBox initial={q} />
      {q && products.length > 0 && (
        <section className="mt-7">
          <h2 className="text-lg font-extrabold">Dishes and drinks</h2>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
            {products.map((p) => <ProductTile key={p.id} product={p} />)}
          </div>
        </section>
      )}
      <section className="mt-8">
        <h2 className="text-lg font-extrabold">{q ? "Cafes" : "All cafes"}</h2>
        {shops.length === 0 && products.length === 0 ? (
          <div className="mt-6 rounded-3xl bg-white p-10 text-center shadow-card">
            <p className="font-bold">Nothing found for “{q}”</p>
            <p className="mt-1 text-sm text-mute">Try a different word, like latte or croissant.</p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:gap-7 lg:grid-cols-3">
            {shops.map((s) => <ShopCard key={s.id} shop={s} />)}
          </div>
        )}
      </section>
    </main>
  );
}
