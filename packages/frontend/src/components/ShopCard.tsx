import Link from "next/link";
import { Clock, MapPin, Star } from "lucide-react";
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
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-bold shadow-sm sm:bottom-3 sm:left-3 sm:px-2.5 sm:py-1 sm:text-xs">
          <Clock size={11} strokeWidth={2.5} /> {shop.prepTimeMin} min
        </span>
        {shop.district && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm sm:top-3 sm:left-3">
            <MapPin size={11} strokeWidth={2.5} /> {shop.district}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-start gap-2 sm:mt-3 sm:gap-3">
        <Img src={shop.logo} alt="" className="h-8 w-8 shrink-0 rounded-xl ring-1 ring-line sm:h-11 sm:w-11 sm:rounded-2xl" iconSize={14} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <h3 className="truncate text-[13px] font-bold sm:text-[16px]">{shop.name}</h3>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold sm:text-sm">
              <Star size={12} className="fill-amber-400 text-amber-400 sm:size-[14px]" /> {shop.rating.toFixed(1)}
            </span>
          </div>
          <p className="truncate text-[12px] text-mute sm:text-sm">{shop.tagline}</p>
        </div>
      </div>
    </Link>
  );
}
