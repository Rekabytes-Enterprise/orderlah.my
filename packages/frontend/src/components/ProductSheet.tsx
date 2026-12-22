"use client";
import { useState } from "react";
import { X } from "lucide-react";
import type { Product, Shop } from "../lib/types";
import { rm } from "../lib/format";
import { useCart } from "../lib/cart";
import { useLoginRequired } from "../lib/session";
import { Img } from "./Img";
import { NewBasketNote, NoteField, QtyBox, useSheet } from "./SheetParts";

export function ProductSheet({ product, shop, onClose }: { product: Product; shop: Shop; onClose: () => void }) {
  const { cart, add, authRequired } = useCart();
  const loginRequired = useLoginRequired() || authRequired;
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [confirmSwitch, setConfirmSwitch] = useState(false);

  useSheet(onClose);

  const otherShop = cart && cart.shopId !== shop.id ? cart.shopName : null;

  function submit() {
    if (otherShop && !confirmSwitch) {
      setConfirmSwitch(true);
      return;
    }
    add({ id: shop.id, slug: shop.slug, name: shop.name }, { productId: product.id, bundleId: null, picks: [], name: product.name, price: product.price, image: product.image, qty, note: note.trim() });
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
          <NoteField note={note} onChange={setNote} />
          {confirmSwitch && otherShop && <NewBasketNote otherShop={otherShop} />}
        </div>
        <div className="pb-safe flex shrink-0 items-center gap-3 border-t border-line px-6 py-4">
          <QtyBox qty={qty} onChange={setQty} />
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
