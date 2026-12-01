"use client";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { useCart } from "../lib/cart";
import { rm } from "../lib/format";

/** Floating basket summary, the way delivery apps keep checkout one tap away. */
export function CartBar() {
  const { cart, count, subtotal } = useCart();
  if (!cart || count === 0) return null;
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-40 px-4 pt-2 pb-4 md:pb-6">
      <Link href="/cart" className="mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-brand-500 px-4 py-3.5 text-white shadow-float transition hover:bg-brand-600 active:scale-[0.99] animate-sheet">
        <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-white/20">
          <ShoppingBag size={20} />
          <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-white px-1 text-[11px] font-extrabold text-brand-600">{count}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-extrabold">View basket</span>
          <span className="block truncate text-xs text-white/85">{cart.shopName}</span>
        </span>
        <span className="text-lg font-extrabold">{rm(subtotal)}</span>
      </Link>
    </div>
  );
}
