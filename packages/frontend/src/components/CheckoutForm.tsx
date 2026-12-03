"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, Minus, Plus, Paperclip, QrCode, ShoppingBag, Truck, User } from "lucide-react";
import { loadProfile, saveProfile, useCart } from "../lib/cart";
import { api, ApiError, uploadReceipt } from "../lib/api";
import { rm } from "../lib/format";
import type { Order, ShopDetail } from "../lib/types";
import { PageHeader } from "./PageHeader";

type Step = "details" | "pay";

export function CheckoutForm({ signedIn, rekaWeb }: { signedIn: boolean; rekaWeb: boolean }) {
  const router = useRouter();
  const { cart, ready, subtotal, count, clear } = useCart();
  const [step, setStep] = useState<Step>("details");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(false);
  const [shop, setShop] = useState<ShopDetail | null>(null);
  const [proof, setProof] = useState<{ url: string; name: string } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [redeem, setRedeem] = useState(0); // whole RM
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

  // Loyalty balance for the redemption control (silently absent if signed out).
  useEffect(() => {
    api<{ balance: number }>("/v1/loyalty")
      .then((v) => setBalance(v.balance))
      .catch(() => setBalance(null));
  }, []);

  // The payment QR lives on the shop record; fetch it once per cart shop.
  useEffect(() => {
    if (!cart) return;
    let stop = false;
    api<ShopDetail>(`/v1/shops/${encodeURIComponent(cart.shopSlug)}`)
      .then((s) => !stop && setShop(s))
      .catch(() => !stop && setShop(null));
    return () => { stop = true; };
  }, [cart?.shopSlug]); // eslint-disable-line react-hooks/exhaustive-deps

  const qr = shop?.paymentQr ?? null;
  const maxRedeemRm = balance == null ? 0 : Math.min(Math.floor(balance / 100), Math.floor(subtotal / 100));
  const payable = subtotal - redeem * 100;

  function submitDetails(event: React.FormEvent) {
    event.preventDefault();
    if (!deliveryAddress.trim()) return setError("Enter a delivery address");
    if (!name.trim() || !phone.trim()) return setError("Name and phone are required");
    setError("");
    setStep("pay");
  }

  // Customers save the QR to pay, then re-attach that same saved file as
  // their "receipt". The QR is already in the browser cache from the <img>
  // above, so its decoded byte size identifies it without another download.
  function looksLikePaymentQr(file: File): boolean {
    if (!qr) return false;
    const href = new URL(qr, window.location.origin).href;
    const entry = performance
      .getEntriesByType("resource")
      .find((e) => e.name === href) as PerformanceResourceTiming | undefined;
    return !!entry && entry.decodedBodySize > 0 && file.size === entry.decodedBodySize;
  }

  async function attachReceipt(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (looksLikePaymentQr(file)) {
      setError("That is the payment QR itself. Pay with it, then attach a screenshot of the payment confirmation.");
      return;
    }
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

  async function placeOrder() {
    if (!cart || !proof) return;
    setBusy(true);
    setError("");
    try {
      const order = await api<Order>("/v1/orders", {
        method: "POST",
        body: {
          shopId: cart.shopId,
          customerName: name,
          customerPhone: phone,
          type: "delivery",
          deliveryAddress,
          paymentProof: proof.url,
          pointsToUse: redeem * 100,
          note,
          items: cart.lines.map((l) => ({ productId: l.productId, qty: l.qty, note: l.note })),
        },
      });
      saveProfile({ name: name.trim(), phone: phone.trim() });
      localStorage.setItem("orderlah.delivery_address", deliveryAddress.trim());
      setPlaced(true);
      clear();
      router.replace(`/orders/${order.code ?? order.id}?placed=1`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setError("Please sign in with Reka Bytes to place orders.");
      } else {
        setError(e instanceof Error ? e.message : "Could not place your order.");
      }
      setBusy(false);
    }
  }

  if (!cart) return <PageHeader title="Checkout" />;

  // Gate: if Reka web sign-in is on, the customer must be signed in.
  if (rekaWeb && !signedIn) {
    return (
      <>
        <PageHeader title="Checkout" subtitle={cart.shopName} back="/cart" />
        <div className="mx-auto max-w-2xl px-4 pt-10 text-center">
          <span className="grid h-20 w-20 place-items-center rounded-3xl bg-brand-50 text-brand-500 mx-auto"><User size={34} strokeWidth={1.6} /></span>
          <h2 className="mt-6 text-xl font-extrabold">Sign in to order</h2>
          <p className="mt-2 text-mute">Use your Reka Bytes account (Google or GitHub) to place delivery orders.</p>
          <a href="/auth/start" className="btn-primary mt-8 inline-flex px-8">Sign in with Reka Bytes</a>
          <p className="mt-3 text-xs text-mute">You will come straight back to checkout.</p>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Checkout" subtitle={cart.shopName} back={step === "pay" ? undefined : "/cart"} />
      <div className="mx-auto max-w-2xl px-4 pt-4 pb-40">
        <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wide">
          <span className={step === "details" ? "text-brand-600" : "text-mute"}>1 · Details</span>
          <span className="h-px flex-1 bg-line" />
          <span className={step === "pay" ? "text-brand-600" : "text-mute"}>2 · Pay &amp; receipt</span>
        </div>

        {step === "details" && (
          <form onSubmit={submitDetails} className="space-y-4">
            <section className="rounded-3xl bg-white p-5 shadow-card">
              <h2 className="font-extrabold flex items-center gap-2"><Truck size={18} className="text-brand-600" /> Delivery to</h2>
              <textarea value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value.slice(0, 200))} required rows={2} maxLength={200} placeholder="Full address — street, number, postcode, area" className="input mt-3 resize-none" />
              <p className="mt-1 text-xs text-mute">The rider brings it here. We will call you on the phone below.</p>
            </section>
            <section className="rounded-3xl bg-white p-5 shadow-card">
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
            {error && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 animate-fade">{error}</p>}
            <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-xl">
              <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-4">
                <div>
                  <p className="text-xs text-mute">Total</p>
                  <p className="text-xl font-extrabold">{rm(subtotal)}</p>
                </div>
                <button className="btn-primary flex-1"><ArrowRight size={18} /> Continue to payment</button>
              </div>
            </div>
          </form>
        )}

        {step === "pay" && (
          <div className="space-y-4">
            {maxRedeemRm > 0 && (
              <section className="rounded-3xl bg-white p-5 shadow-card">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-extrabold">Loyalty points</h2>
                    <p className="text-xs text-mute">{balance} points available · 100 = RM 1</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-2xl bg-stone-100 p-1">
                    <button type="button" onClick={() => setRedeem((r) => Math.max(0, r - 1))} disabled={redeem <= 0} aria-label="Redeem less" className="grid h-9 w-9 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-40">
                      <Minus size={15} />
                    </button>
                    <span className="w-16 text-center font-extrabold">−RM {redeem.toFixed(2)}</span>
                    <button type="button" onClick={() => setRedeem((r) => Math.min(maxRedeemRm, r + 1))} disabled={redeem >= maxRedeemRm} aria-label="Redeem more" className="grid h-9 w-9 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-40">
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {qr ? (
              <section className="rounded-3xl bg-white p-5 shadow-card">
                <h2 className="font-extrabold flex items-center gap-2"><QrCode size={18} className="text-brand-600" /> Scan to pay {cart.shopName}</h2>
                <div className="mt-4 flex flex-col items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr} alt="Payment QR code" className="h-56 w-56 rounded-2xl bg-white object-contain p-3 shadow-card" />
                  <p className="mt-3 text-3xl font-extrabold tracking-tight">{rm(subtotal)}</p>
                  <p className="text-xs text-mute">Pay exactly this amount via DuitNow or FPX</p>
                </div>
              </section>
            ) : (
              <section className="rounded-3xl bg-white p-5 shadow-card">
                <p className="text-sm text-mute">This shop has not set up a payment QR yet, so orders are paused.</p>
              </section>
            )}

            <section className="rounded-3xl bg-white p-5 shadow-card">
              <h2 className="font-extrabold">Attach your payment receipt</h2>
              <p className="mt-1 text-xs text-mute">A screenshot of the <strong>payment confirmation</strong> from your bank or e-wallet app, or its PDF. Not the QR code itself.</p>
              <input ref={fileInput} type="file" accept=".png,.jpg,.jpeg,.webp,.gif,.pdf" className="hidden" onChange={attachReceipt} />
              {proof ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2.5 text-sm">
                  <Check size={16} className="text-emerald-600" />
                  <span className="flex-1 truncate font-semibold">{proof.name}</span>
                  <button type="button" onClick={() => fileInput.current?.click()} className="text-xs font-bold text-brand-600">Replace</button>
                  <button type="button" aria-label="Remove receipt" onClick={() => setProof(null)} className="text-xs font-bold text-rose-600">Remove</button>
                </div>
              ) : (
                <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()} className="btn mt-3 w-full border border-line bg-white">
                  {uploading ? <Loader2 size={16} className="animate-spin" /> : <Paperclip size={16} />}
                  {uploading ? "Uploading…" : "Attach PNG, JPG or PDF"}
                </button>
              )}
            </section>

            <section className="rounded-3xl bg-white p-5 shadow-card">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold">Order summary</h2>
                <button onClick={() => setStep("details")} className="text-sm font-bold text-brand-600 inline-flex items-center gap-1"><ArrowLeft size={14} /> Edit</button>
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                {cart.lines.map((l) => (
                  <li key={l.key} className="flex gap-3">
                    <span className="w-7 font-bold text-brand-600">{l.qty}x</span>
                    <span className="flex-1">{l.name}{l.note && <span className="block text-xs text-mute">{l.note}</span>}</span>
                    <span className="font-semibold">{rm(l.qty * l.price)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex justify-between border-t border-dashed border-line pt-3 font-extrabold">
                <span>Total ({count} {count === 1 ? "item" : "items"})</span>
                <span>{rm(subtotal)}</span>
              </div>
            </section>

            {error && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 animate-fade">{error}</p>}

            <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-xl">
              <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-4">
                <div>
                  <p className="text-xs text-mute">{proof ? "Receipt attached" : "Receipt required"}</p>
                  <p className="text-xl font-extrabold">{rm(subtotal)}</p>
                </div>
                <button disabled={busy || uploading || !proof || !qr} onClick={placeOrder} className="btn-primary flex-1 disabled:opacity-40">
                  {busy ? <Loader2 size={18} className="animate-spin" /> : <ShoppingBag size={18} />}
                  {busy ? "Placing order…" : "Place order"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
