"use client";
import Link from "next/link";
import { useState } from "react";
import { Clock, MapPin, Plus, Star } from "lucide-react";
import { shopApi } from "../lib/api";
import { shopBody } from "../lib/shop";
import type { Shop } from "../lib/types";
import { Img } from "./Img";
import { Empty, ErrorNote, PageTitle, Toggle } from "./ui";

/** Initial list comes from the server render; toggles update optimistically. */
export function ShopsBoard({ initialShops }: { initialShops: Shop[] }) {
  const [shops, setShops] = useState(initialShops);
  const [error, setError] = useState("");

  async function setOpen(shop: Shop, isOpen: boolean) {
    setShops((list) => list.map((s) => (s.id === shop.id ? { ...s, isOpen } : s)));
    try {
      await shopApi(`/shops/${shop.id}`, "PUT", shopBody({ ...shop, isOpen }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    }
  }

  return (
    <>
      <PageTitle title="Shops" subtitle="Each shop has its own profile page and menu" action={<Link href="/shops/new" className="btn-primary"><Plus size={16} /> Add shop</Link>} />
      <ErrorNote message={error} />
      {shops.length === 0 && <Empty title="No shops yet" body="Add your cafe with a logo, cover photo and opening hours." action={<Link href="/shops/new" className="btn-primary">Add shop</Link>} />}
      <div className="grid gap-5 md:grid-cols-2">
        {shops.map((s) => (
          <div key={s.id} className="card overflow-hidden">
            <Link href={`/shops/${s.id}`} className="block">
              <Img src={s.cover} alt="" className="aspect-[16/7] w-full" />
            </Link>
            <div className="p-5">
              <div className="flex items-start gap-3">
                <Img src={s.logo} alt="" className="-mt-12 h-16 w-16 shrink-0 rounded-2xl border-4 border-white shadow-card" iconSize={20} />
                <div className="min-w-0 flex-1">
                  <Link href={`/shops/${s.id}`} className="block truncate text-lg font-extrabold hover:text-brand-600">{s.name}</Link>
                  <p className="truncate text-sm text-mute">{s.tagline || "No tagline yet"}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
                <span className="inline-flex items-center gap-1"><Star size={13} className="fill-amber-400 text-amber-400" /> {s.rating.toFixed(1)}</span>
                <span className="inline-flex items-center gap-1"><Clock size={13} /> {s.prepTimeMin} min</span>
                {s.address && <span className="inline-flex min-w-0 items-center gap-1"><MapPin size={13} /> <span className="truncate">{s.address}</span></span>}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {s.acceptsDelivery && <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold">Delivery</span>}
                {s.acceptsPickup && <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold">Self pickup</span>}
                {s.acceptsDineIn && <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold">Dine-in</span>}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
                <label className="flex items-center gap-3 text-sm font-semibold">
                  <Toggle checked={s.isOpen} onChange={(v) => setOpen(s, v)} label="Open for orders" />
                  {s.isOpen ? "Taking orders" : "Closed"}
                </label>
                <div className="flex items-center gap-3 text-sm">
                  <Link href={`/products?shop=${s.id}`} className="text-mute">{s.productCount ?? 0} items</Link>
                  <Link href={`/shops/${s.id}`} className="font-bold text-brand-600">Edit</Link>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
