"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banknote, Check, Loader2, Paperclip, QrCode, ShoppingBag, Store, Trash2, Truck, Utensils } from "lucide-react";
import { loadProfile, rememberOrder, saveProfile, useCart } from "../../lib/cart";
import { api, uploadReceipt } from "../../lib/api";
import { rm } from "../../lib/format";
import type { Order, ShopDetail } from "../../lib/types";
import { PageHeader } from "../../components/PageHeader";

type OrderType = "delivery" | "pickup" | "dine_in";

export default function CheckoutPage() {
  const router = useRouter();
  const { cart, ready, subtotal, count, clear } = useCart();
  const [type, setType] = useState<OrderType>("delivery");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [tableNo, setTableNo] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [proof, setProof] = useState<{ url: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const p = loadProfile();
    setName(p.name);
    setPhone(p.phone);
    const saved = localStorage.getItem("orderlah.delivery_address");
    if (saved) setDeliveryAddress(saved);
  }, []);

  useEffect(() => {
    if (ready && !cart && !placed) router.replace("/cart");
  }, [ready, cart, placed, router]);

  // The payment QR belongs to the shop; fetch it once per cart shop.
  useEffect(() => {
    if (!cart) return;
    let stop = false;
    api<ShopDetail>(`/v1/shops/${encodeURIComponent(cart.shopSlug)}`)
      .then((shop) => !stop && setQr(shop.paymentQr))
      .catch(() => !stop && setQr(null));
    return () => { stop = true; };
  }, [cart?.shopSlug]); // eslint-disable-line react-hooks/exhaustive-deps

  async function attachReceipt(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const url = await uploadReceipt(file);
      setProof({ url, name: file.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the receipt.");
    } finally {
      setUploading(false);
    }
  }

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
          deliveryAddress: type === "delivery" ? deliveryAddress : null,
          paymentProof: proof?.url ?? null,
          note,
          items: cart.lines.map((l) => ({ productId: l.productId, qty: l.qty, note: l.note })),
        },
      });
      saveProfile({ name: name.trim(), phone: phone.trim() });
      if (type === "delivery") localStorage.setItem("orderlah.delivery_address", deliveryAddress.trim());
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
          <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-stone-100 p-1">
            {([
              ["delivery", "Delivery", Truck],
              ["pickup", "Pickup", Store],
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
          {type === "delivery" && (
            <label className="mt-4 block animate-fade">
              <span className="text-sm font-bold">Deliver to</span>
              <textarea
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value.slice(0, 200))}
                required
                rows={2}
                maxLength={200}
                placeholder="Full address — street, number, postcode, area"
                className="input mt-1.5 resize-none"
              />
              <span className="mt-1 block text-xs text-mute">The rider brings it here. We will call you on the phone above.</span>
            </label>
          )}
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
          {qr ? (
            <div className="mt-3 rounded-2xl border-2 border-brand-500 bg-brand-50/40 p-5">
              <p className="flex items-center gap-2 font-bold"><QrCode size={18} className="text-brand-600" /> Scan to pay {cart.shopName}</p>
              <div className="mt-4 flex flex-col items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="Payment QR code" className="h-52 w-52 rounded-2xl bg-white object-contain p-3 shadow-card" />
                <p className="mt-3 text-3xl font-extrabold tracking-tight">{rm(subtotal)}</p>
                <p className="text-xs text-mute">Pay exactly this amount via DuitNow or FPX</p>
              </div>
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-sm font-bold">Attach your receipt <span className="font-normal text-mute">(helps us confirm faster)</span></p>
                <input ref={fileInput} type="file" accept=".png,.jpg,.jpeg,.webp,.gif,.pdf" className="hidden" onChange={attachReceipt} />
                {proof ? (
                  <div className="mt-2 flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm shadow-card">
                    <Check size={16} className="text-emerald-600" />
                    <span className="flex-1 truncate font-semibold">{proof.name}</span>
                    <button type="button" aria-label="Remove receipt" onClick={() => setProof(null)} className="grid h-8 w-8 place-items-center rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 size={15} /></button>
                  </div>
                ) : (
                  <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()} className="btn mt-2 w-full border border-line bg-white">
                    {uploading ? <Loader2 size={16} className="animate-spin" /> : <Paperclip size={16} />}
                    {uploading ? "Uploading…" : "Attach PNG, JPG or PDF"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-3 rounded-2xl border-2 border-brand-500 bg-brand-50/50 p-4">
              <Banknote size={22} className="text-brand-600" />
              <div className="flex-1">
                <p className="font-bold">Pay at the counter</p>
                <p className="text-xs text-mute">Cash, card or e-wallet when you get your order</p>
              </div>
              <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-brand-500"><span className="h-2.5 w-2.5 rounded-full bg-brand-500" /></span>
            </div>
          )}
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
              <p className="text-xs text-mute">{qr ? (proof ? "Receipt attached" : "Scan QR to pay") : "Pay at counter"}</p>
              <p className="text-xl font-extrabold">{rm(subtotal)}</p>
            </div>
            <button disabled={busy || uploading} className="btn-primary flex-1">
              {busy ? <Loader2 size={18} className="animate-spin" /> : <ShoppingBag size={18} />}
              {busy ? "Placing order…" : "Place order"}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
