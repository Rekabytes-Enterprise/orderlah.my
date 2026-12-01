"use client";
import { useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import type { Product, Shop } from "../lib/types";
import { rm } from "../lib/format";
import { useCart } from "../lib/cart";
import { useLoginRequired } from "../lib/session";
import { Img } from "./Img";

export function ProductSheet({ product, shop, onClose }: { product: Product; shop: Shop; onClose: () => void }) {
  const { cart, add, authRequired } = useCart();
  const loginRequired = useLoginRequired() || authRequired;
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [confirmSwitch, setConfirmSwitch] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const otherShop = cart && cart.shopId !== shop.id ? cart.shopName : null;

  function submit() {
    if (otherShop && !confirmSwitch) {
      setConfirmSwitch(true);
      return;
    }
    add({ id: shop.id, slug: shop.slug, name: shop.name }, { productId: product.id, name: product.name, price: product.price, image: product.image, qty, note: note.trim() });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 animate-fade md:items-center" onClick={onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white animate-sheet md:rounded-[28px]" onClick={(e) => e.stopPropagation()}>
        <div className="relative shrink-0">
          <Img src={product.image} alt={product.name} className="aspect-[16/11] w-full" iconSize={56} />
          <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-card">
            <X size={20} />
          </button>
        </div>
        <div className="overflow-y-auto px-6 pt-5 pb-4">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-2xl leading-tight font-extrabold tracking-tight">{product.name}</h3>
            <span className="shrink-0 text-xl font-extrabold">{rm(product.price)}</span>
          </div>
          {product.description && <p className="mt-2 leading-relaxed text-stone-600">{product.description}</p>}
          <label className="mt-6 block">
            <span className="flex items-baseline justify-between">
              <span className="font-bold">Note to the cafe</span>
              <span className="text-xs text-mute">Optional</span>
            </span>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} rows={2} placeholder="e.g. Oat milk, less sugar, extra hot" className="input mt-2 resize-none" />
          </label>
          {confirmSwitch && otherShop && (
            <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 animate-fade">
              <p className="font-bold">Start a new basket?</p>
              <p className="mt-1">Your basket has items from {otherShop}. Adding this will clear them.</p>
            </div>
          )}
        </div>
        <div className="pb-safe flex shrink-0 items-center gap-3 border-t border-line px-6 py-4">
          <div className="flex items-center gap-1 rounded-2xl bg-stone-100 p-1">
            <button onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="Fewer" className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-40">
              <Minus size={17} />
            </button>
            <span className="w-8 text-center font-extrabold">{qty}</span>
            <button onClick={() => setQty((q) => Math.min(50, q + 1))} aria-label="More" className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-sm">
              <Plus size={17} />
            </button>
          </div>
          {loginRequired ? (
            <a href={`/auth/start?next=/shop/${shop.slug}`} className="btn-primary flex-1 justify-center px-5">
              Sign in to order
            </a>
          ) : (
            <button onClick={submit} className="btn-primary flex-1 justify-between px-5 whitespace-nowrap">
              <span>{confirmSwitch ? "Clear and add" : "Add"}</span>
              <span>{rm(product.price * qty)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
