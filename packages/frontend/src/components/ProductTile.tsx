import Link from "next/link";
import { Plus } from "lucide-react";
import type { Product } from "../lib/types";
import { rm } from "../lib/format";
import { Img } from "./Img";

/** Compact card used in horizontal rails and search results. */
export function ProductTile({ product, showShop = true }: { product: Product; showShop?: boolean }) {
  return (
    <Link href={`/shop/${product.shopSlug}?item=${product.id}`} className="group block w-full">
      <div className="relative overflow-hidden rounded-2xl">
        <Img src={product.image} alt={product.name} className="aspect-square w-full transition duration-500 group-hover:scale-[1.05]" />
        <span className="absolute right-2 bottom-2 grid h-9 w-9 place-items-center rounded-full bg-white text-brand-600 shadow-card transition group-hover:bg-brand-500 group-hover:text-white">
          <Plus size={18} strokeWidth={2.6} />
        </span>
      </div>
      <h4 className="mt-2 line-clamp-1 text-[15px] font-bold">{product.name}</h4>
      {showShop && <p className="line-clamp-1 text-xs text-mute">{product.shopName}</p>}
      <p className="mt-0.5 text-[15px] font-bold text-brand-600">{rm(product.price)}</p>
    </Link>
  );
}
