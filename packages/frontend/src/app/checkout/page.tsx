"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Banknote, CreditCard, Loader2, ShoppingBag, Smartphone, Store, Utensils } from "lucide-react";
import { loadProfile, rememberOrder, saveProfile, useCart } from "../../lib/cart";
import { api } from "../../lib/api";
import { rm } from "../../lib/format";
import type { Order } from "../../lib/types";
import { PageHeader } from "../../components/PageHeader";

export default function CheckoutPage() {
  const router = useRouter();
  const { cart, ready, subtotal, count, clear } = useCart();
  const [type, setType] = useState<"pickup" | "dine_in">("pickup");
  const [tableNo, setTableNo] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(false);

  useEffect(() => {
    const p = loadProfile();
    setName(p.name);
    setPhone(p.phone);
  }, []);

  useEffect(() => {
    if (ready && !cart && !placed) router.replace("/cart");
  }, [ready, cart, placed, router]);

  async function placeOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!cart) return;
    setBusy(true);
    setError("");
    try {
      const order = await api<Order>("/v1/orders", {
        method: "POST",
        body: {
          shopId: cart.shopId,
          customerName: name,
          customerPhone: phone,
          type,
          tableNo: type === "dine_in" ? tableNo : null,
          note,
          items: cart.lines.map((l) => ({ productId: l.productId, qty: l.qty, note: l.note })),
        },
      });
      saveProfile({ name: name.trim(), phone: phone.trim() });
      rememberOrder(order.id);
      setPlaced(true);
      clear();
      router.replace(`/orders/${order.id}?placed=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not place your order.");
      setBusy(false);
    }
  }

  if (!cart) return <PageHeader title="Checkout" />;

  return (
    <>
      <PageHeader title="Checkout" subtitle={cart.shopName} back="/cart" />
      <form onSubmit={placeOrder} className="mx-auto max-w-2xl px-4 pt-4 pb-40">
        <section className="rounded-3xl bg-white p-5 shadow-card">
          <h2 className="font-extrabold">How do you want it?</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-1">
            {([
              ["pickup", "Self pickup", Store],
              ["dine_in", "Dine-in", Utensils],
            ] as const).map(([value, label, Icon]) => (
              <button
                type="button"
                key={value}
                onClick={() => setType(value)}
                className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition ${type === value ? "bg-white text-ink shadow-sm" : "text-mute"}`}
              >
                <Icon size={17} /> {label}
              </button>
            ))}
          </div>
          {type === "dine_in" && (
            <label className="mt-4 block animate-fade">
              <span className="text-sm font-bold">Table number</span>
              <input value={tableNo} onChange={(e) => setTableNo(e.target.value.slice(0, 10))} required placeholder="e.g. 12" className="input mt-1.5" inputMode="numeric" />
            </label>
          )}
          {type === "pickup" && <p className="mt-3 text-sm text-mute">Collect at the counter. We will show you when it is ready.</p>}
        </section>

        <section className="mt-4 rounded-3xl bg-white p-5 shadow-card">
          <h2 className="font-extrabold">Your details</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-bold">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" placeholder="So we can call you" className="input mt-1.5" />
            </label>
            <label className="block">
              <span className="text-sm font-bold">Phone</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} required maxLength={20} type="tel" autoComplete="tel" placeholder="012-345 6789" className="input mt-1.5" />
            </label>
          </div>
          <label className="mt-3 block">
            <span className="text-sm font-bold">Note for the whole order <span className="font-normal text-mute">(optional)</span></span>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} rows={2} placeholder="Anything the cafe should know" className="input mt-1.5 resize-none" />
          </label>
        </section>

        <section className="mt-4 rounded-3xl bg-white p-5 shadow-card">
          <h2 className="font-extrabold">Payment</h2>
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-3 rounded-2xl border-2 border-brand-500 bg-brand-50/50 p-4">
              <Banknote size={22} className="text-brand-600" />
              <div className="flex-1">
                <p className="font-bold">Pay at the counter</p>
                <p className="text-xs text-mute">Cash, card or e-wallet when you collect</p>
              </div>
              <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-brand-500"><span className="h-2.5 w-2.5 rounded-full bg-brand-500" /></span>
            </div>
            {([
              ["Card", CreditCard],
              ["E-wallet / DuitNow", Smartphone],
            ] as const).map(([label, Icon]) => (
              <div key={label} className="flex items-center gap-3 rounded-2xl border border-line p-4 opacity-55">
                <Icon size={22} />
                <p className="flex-1 font-semibold">{label}</p>
                <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-mute">Coming soon</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-4 rounded-3xl bg-white p-5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold">Order summary</h2>
            <Link href="/cart" className="text-sm font-bold text-brand-600">Edit</Link>
          </div>
          <ul className="mt-3 space-y-2 text-sm">
            {cart.lines.map((l) => (
              <li key={l.key} className="flex gap-3">
                <span className="w-7 font-bold text-brand-600">{l.qty}x</span>
                <span className="flex-1">
                  {l.name}
                  {l.note && <span className="block text-xs text-mute">{l.note}</span>}
                </span>
                <span className="font-semibold">{rm(l.qty * l.price)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-between border-t border-dashed border-line pt-3 font-extrabold">
            <span>Total ({count} {count === 1 ? "item" : "items"})</span>
            <span>{rm(subtotal)}</span>
          </div>
        </section>

        {error && <p role="alert" className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 animate-fade">{error}</p>}

        <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-xl">
          <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-4">
            <div>
              <p className="text-xs text-mute">Pay at counter</p>
              <p className="text-xl font-extrabold">{rm(subtotal)}</p>
            </div>
            <button disabled={busy} className="btn-primary flex-1">
              {busy ? <Loader2 size={18} className="animate-spin" /> : <ShoppingBag size={18} />}
              {busy ? "Placing order…" : "Place order"}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
