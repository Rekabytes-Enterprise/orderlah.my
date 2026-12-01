"use client";
import Link from "next/link";
import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useCart } from "../../lib/cart";
import { rm } from "../../lib/format";
import { Img } from "../../components/Img";
import { PageHeader } from "../../components/PageHeader";

export default function CartPage() {
  const { cart, ready, subtotal, count, setQty, clear } = useCart();

  if (!ready) return <PageHeader title="Your basket" back="/" />;

  if (!cart) {
    return (
      <>
        <PageHeader title="Your basket" back="/" />
        <main className="mx-auto flex max-w-md flex-col items-center px-6 pt-20 text-center">
          <span className="grid h-24 w-24 place-items-center rounded-full bg-brand-50 text-brand-500">
            <ShoppingBag size={40} strokeWidth={1.6} />
          </span>
          <h2 className="mt-6 text-xl font-extrabold">Your basket is empty</h2>
          <p className="mt-2 text-mute">Find a cafe you like and add something tasty.</p>
          <Link href="/" className="btn-primary mt-8 px-8">Browse cafes</Link>
        </main>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Your basket" subtitle={cart.shopName} />
      <main className="mx-auto max-w-2xl px-4 pt-4 pb-40">
        <div className="rounded-3xl bg-white p-2 shadow-card">
          {cart.lines.map((line) => (
            <div key={line.key} className="flex gap-3 border-b border-line p-3 last:border-0">
              <Img src={line.image} alt={line.name} className="h-16 w-16 shrink-0 rounded-2xl" iconSize={20} />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2">
                  <p className="font-bold">{line.name}</p>
                  <p className="font-bold">{rm(line.price * line.qty)}</p>
                </div>
                {line.note && <p className="mt-0.5 line-clamp-2 text-sm text-mute">{line.note}</p>}
                <div className="mt-2 flex items-center gap-1">
                  <button onClick={() => setQty(line.key, line.qty - 1)} aria-label={line.qty === 1 ? "Remove" : "Fewer"} className="grid h-8 w-8 place-items-center rounded-full border border-line hover:bg-stone-50">
                    {line.qty === 1 ? <Trash2 size={14} className="text-rose-500" /> : <Minus size={14} />}
                  </button>
                  <span className="w-8 text-center font-bold">{line.qty}</span>
                  <button onClick={() => setQty(line.key, line.qty + 1)} aria-label="More" className="grid h-8 w-8 place-items-center rounded-full border border-line hover:bg-stone-50">
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between px-1">
          <Link href={`/shop/${cart.shopSlug}`} className="inline-flex items-center gap-1 text-sm font-bold text-brand-600">
            <Plus size={15} /> Add more items
          </Link>
          <button onClick={clear} className="text-sm font-semibold text-mute hover:text-rose-600">Clear basket</button>
        </div>

        <div className="mt-6 rounded-3xl bg-white p-5 shadow-card">
          <h2 className="font-extrabold">Summary</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-mute">Subtotal ({count} {count === 1 ? "item" : "items"})</dt><dd className="font-semibold">{rm(subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-mute">Service fee</dt><dd className="font-semibold text-emerald-600">Free</dd></div>
            <div className="flex justify-between border-t border-dashed border-line pt-3 text-base"><dt className="font-extrabold">Total</dt><dd className="font-extrabold">{rm(subtotal)}</dd></div>
          </dl>
        </div>
      </main>
      <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-4">
          <div>
            <p className="text-xs text-mute">Total</p>
            <p className="text-xl font-extrabold">{rm(subtotal)}</p>
          </div>
          <Link href="/checkout" className="btn-primary flex-1">Go to checkout</Link>
        </div>
      </div>
    </>
  );
}
