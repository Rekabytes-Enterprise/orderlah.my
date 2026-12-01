import Link from "next/link";
import { Clock, Star } from "lucide-react";
import type { Shop } from "../lib/types";
import { Img } from "./Img";

export function ShopCard({ shop }: { shop: Shop }) {
  return (
    <Link href={`/shop/${shop.slug}`} className="group block">
      <div className="relative overflow-hidden rounded-3xl">
        <Img src={shop.cover} alt={shop.name} className="aspect-[16/9] w-full transition duration-500 group-hover:scale-[1.04]" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
        {!shop.isOpen && (
          <div className="absolute inset-0 grid place-items-center bg-black/55 backdrop-blur-[1px]">
            <span className="rounded-full bg-white px-4 py-1.5 text-sm font-bold">Closed for now</span>
          </div>
        )}
        <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold shadow-sm">
          <Clock size={12} strokeWidth={2.5} /> {shop.prepTimeMin} min
        </span>
      </div>
      <div className="mt-3 flex items-start gap-3">
        <Img src={shop.logo} alt="" className="h-11 w-11 shrink-0 rounded-2xl ring-1 ring-line" iconSize={18} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-[16px] font-bold">{shop.name}</h3>
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold">
              <Star size={14} className="fill-amber-400 text-amber-400" /> {shop.rating.toFixed(1)}
            </span>
          </div>
          <p className="truncate text-sm text-mute">{shop.tagline}</p>
        </div>
      </div>
    </Link>
  );
}
