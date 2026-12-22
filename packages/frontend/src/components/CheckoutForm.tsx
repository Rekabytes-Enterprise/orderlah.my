"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Gift, Loader2, Paperclip, QrCode, ShoppingBag, TicketPercent, Truck, User, Utensils, X } from "lucide-react";
import { lineInput, loadProfile, saveProfile, useCart } from "../lib/cart";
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
  const [tableNo, setTableNo] = useState("");
  const [mode, setMode] = useState<"delivery" | "pickup" | "dine_in">("delivery");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(false);
  const [shop, setShop] = useState<ShopDetail | null>(null);
  const [proof, setProof] = useState<{ url: string; name: string } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [usePoints, setUsePoints] = useState(false); // toggle: spend everything
  const [voucher, setVoucher] = useState<{ code: string; discount: number } | null>(null);
  const [voucherInput, setVoucherInput] = useState("");
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [voucherError, setVoucherError] = useState("");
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
  // Only modes the shop offers; the chosen one falls back to the first
  // available once the shop record arrives.
  const offered = shop
    ? ([
        shop.acceptsDelivery && "delivery",
        shop.acceptsPickup && "pickup",
        shop.acceptsDineIn && "dine_in",
      ].filter(Boolean) as ("delivery" | "pickup" | "dine_in")[])
    : ["delivery" as const];
  const activeMode = offered.includes(mode) ? mode : offered[0];
  useEffect(() => {
    if (shop && !offered.includes(mode)) setMode(offered[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop]);
  // A voucher change invalidates the quote: prices moved, so start clean.
  useEffect(() => {
    setVoucher(null);
    setVoucherError("");
  }, [subtotal, cart?.shopId]);
  const voucherDiscount = voucher?.discount ?? 0;
  // 1 point = 1 sen. The toggle spends the whole balance, capped by what is
  // left after the voucher; nothing below the 10-point minimum can be used.
  const redeemablePoints = balance == null ? 0 : Math.min(balance, subtotal - voucherDiscount);
  const canRedeem = redeemablePoints >= 10;
  const pointsToUse = usePoints && canRedeem ? redeemablePoints : 0;
  const payable = subtotal - voucherDiscount - pointsToUse;

  async function applyVoucher() {
    const code = voucherInput.trim();
    if (!code || !cart || voucherBusy) return;
    setVoucherBusy(true);
    setVoucherError("");
    try {
      const v = await api<{ code: string; discount: number }>("/v1/vouchers/quote", {
        method: "POST",
        body: { shopId: cart.shopId, code, subtotal },
      });
      setVoucher(v);
    } catch (e) {
      setVoucher(null);
      setVoucherError(e instanceof Error ? e.message : "Could not apply that voucher.");
    } finally {
      setVoucherBusy(false);
    }
  }

  function submitDetails(event: React.FormEvent) {
    event.preventDefault();
    if (activeMode === "delivery" && !deliveryAddress.trim()) return setError("Enter a delivery address");
    if (activeMode === "dine_in" && !tableNo.trim()) return setError("Enter your table number");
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
          type: activeMode,
          deliveryAddress: activeMode === "delivery" ? deliveryAddress : "",
          tableNo: activeMode === "dine_in" ? tableNo : null,
          paymentProof: proof.url,
          pointsToUse,
          voucher: voucher?.code ?? null,
          note,
          items: cart.lines.map(lineInput),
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
              <h2 className="font-extrabold">How do you want it?</h2>
              {offered.length > 1 && (
                <div className="mt-3 flex gap-2">
                  {([["delivery", "Delivery", Truck], ["pickup", "Self pickup", ShoppingBag], ["dine_in", "Dine-in", Utensils]] as const)
                    .filter(([k]) => offered.includes(k))
                    .map(([k, label, Icon]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setMode(k)}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition ${activeMode === k ? "border-brand-500 bg-brand-50 text-brand-600" : "border-line bg-white text-stone-500 hover:border-brand-200"}`}
                      >
                        <Icon size={15} /> {label}
                      </button>
                    ))}
                </div>
              )}
              {activeMode === "delivery" && (
                <>
                  <textarea value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value.slice(0, 200))} required rows={2} maxLength={200} placeholder="Full address — street, number, postcode, area" className="input mt-3 resize-none" />
                  <p className="mt-1 text-xs text-mute">The rider brings it here. We will call you on the phone below.</p>
                </>
              )}
              {activeMode === "pickup" && (
                <p className="mt-3 text-sm text-mute">Pay by QR when you order, then collect at the counter when it's ready.</p>
              )}
              {activeMode === "dine_in" && (
                <>
                  <label className="mt-3 block">
                    <span className="text-sm font-bold">Table number</span>
                    <input value={tableNo} onChange={(e) => setTableNo(e.target.value.slice(0, 20))} required maxLength={20} placeholder="e.g. 12" className="input mt-1.5" />
                  </label>
                  <p className="mt-1 text-xs text-mute">The cafe brings it to your table.</p>
                </>
              )}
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
            {balance !== null && balance > 0 && (
              <section className="rounded-3xl bg-white p-5 shadow-card">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="font-extrabold flex items-center gap-2"><Gift size={18} className={canRedeem ? "text-brand-600" : "text-stone-300"} /> Use cashback</h2>
                    {canRedeem ? (
                      <>
                        <p className="text-xs text-mute">
                          {balance.toLocaleString("en-MY")} points · {pointsToUse === 0 || redeemablePoints < balance ? `worth ${rm(redeemablePoints)} off this order` : `all ${redeemablePoints.toLocaleString("en-MY")} points off`}
                        </p>
                        {pointsToUse > 0 && (
                          <p className="mt-1 text-sm font-bold text-emerald-600">−{rm(pointsToUse)} applied · pay {rm(payable)}</p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-mute">
                        {balance} points so far — 10 points (RM 0.10) is the minimum to redeem.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pointsToUse > 0}
                    disabled={!canRedeem}
                    aria-label="Use all cashback points"
                    onClick={() => setUsePoints((v) => !v)}
                    className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${!canRedeem ? "bg-stone-100" : pointsToUse > 0 ? "bg-emerald-500" : "bg-stone-200"}`}
                  >
                    <span className={`absolute top-1 grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-all ${!canRedeem ? "left-1 opacity-60" : pointsToUse > 0 ? "left-7" : "left-1"}`} />
                  </button>
                </div>
              </section>
            )}

            <section className="rounded-3xl bg-white p-5 shadow-card">
              <h2 className="font-extrabold flex items-center gap-2"><TicketPercent size={18} className="text-brand-600" /> Voucher</h2>
              {voucher ? (
                <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500 text-white"><Check size={14} /></span>
                  <span className="min-w-0 flex-1 truncate font-mono text-sm font-extrabold">
                    {voucher.code} <span className="ml-1 font-sans font-bold text-emerald-700">−{rm(voucher.discount)}</span>
                  </span>
                  <button type="button" aria-label="Remove voucher" onClick={() => { setVoucher(null); setVoucherInput(""); }} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-mute transition hover:bg-rose-50 hover:text-rose-600"><X size={14} /></button>
                </div>
              ) : (
                <div className="mt-3 flex gap-2">
                  <input
                    value={voucherInput}
                    onChange={(e) => setVoucherInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))}
                    maxLength={10}
                    placeholder="Enter code"
                    className="input font-mono text-sm font-bold uppercase"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyVoucher(); } }}
                  />
                  <button type="button" onClick={applyVoucher} disabled={!voucherInput.trim() || voucherBusy} className="btn-dark shrink-0">
                    {voucherBusy ? <Loader2 size={15} className="animate-spin" /> : "Apply"}
                  </button>
                </div>
              )}
              {voucherError && <p className="mt-2 text-xs font-semibold text-rose-600">{voucherError}</p>}
            </section>

            {qr ? (
              <section className="rounded-3xl bg-white p-5 shadow-card">
                <h2 className="font-extrabold flex items-center gap-2"><QrCode size={18} className="text-brand-600" /> Scan to pay {cart.shopName}</h2>
                <div className="mt-4 flex flex-col items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr} alt="Payment QR code" className="h-56 w-56 rounded-2xl bg-white object-contain p-3 shadow-card" />
                  <p className="mt-3 flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold tracking-tight">{rm(payable)}</span>
                    {pointsToUse > 0 && <span className="text-base font-semibold text-mute line-through">{rm(subtotal)}</span>}
                  </p>
                  <p className="text-xs text-mute">Pay exactly this amount via DuitNow or FPX{pointsToUse > 0 ? " — cashback already deducted" : ""}</p>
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
                <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500 text-white"><Check size={14} /></span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{proof.name}</span>
                  <button type="button" onClick={() => fileInput.current?.click()} className="shrink-0 rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-50">Replace</button>
                  <button type="button" aria-label="Remove receipt" onClick={() => setProof(null)} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-mute transition hover:bg-rose-50 hover:text-rose-600"><X size={14} /></button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInput.current?.click()}
                  className="mt-3 flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line bg-canvas px-4 py-7 text-center transition hover:border-brand-200 hover:bg-brand-50/50 disabled:opacity-60"
                >
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-brand-500 shadow-card">
                    {uploading ? <Loader2 size={20} className="animate-spin" /> : <Paperclip size={20} />}
                  </span>
                  <span className="text-sm font-bold">{uploading ? "Uploading receipt…" : "Tap to attach payment screenshot"}</span>
                  <span className="text-xs text-mute">PNG, JPG, WebP, GIF or PDF · up to 5 MB</span>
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
                    <span className="flex-1">{l.name}{l.picks.map((p) => <span key={`${p.choiceId}-${p.productId}`} className="block text-xs text-mute">{p.qty * l.qty}x {p.name}</span>)}{l.note && <span className="block text-xs text-mute">{l.note}</span>}</span>
                    <span className="font-semibold">{rm(l.qty * l.price)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex justify-between border-t border-dashed border-line pt-3 font-extrabold">
                <span>Total ({count} {count === 1 ? "item" : "items"})</span>
                <span>{rm(subtotal)}</span>
              </div>
              {voucher && (
                <div className="mt-1.5 flex justify-between text-sm">
                  <span className="font-semibold text-violet-700">Voucher {voucher.code}</span>
                  <span className="font-bold text-violet-700">−{rm(voucher.discount)}</span>
                </div>
              )}
              {pointsToUse > 0 && (
                <>
                  <div className="mt-1.5 flex justify-between text-sm">
                    <span className="font-semibold text-emerald-700">Cashback applied ({pointsToUse.toLocaleString("en-MY")} pts)</span>
                    <span className="font-bold text-emerald-700">−{rm(pointsToUse)}</span>
                  </div>
                  <div className="mt-1.5 flex justify-between font-extrabold">
                    <span>Payable</span>
                    <span>{rm(payable)}</span>
                  </div>
                </>
              )}
            </section>

            {error && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 animate-fade">{error}</p>}

            <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur-xl">
              <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3 sm:gap-4 sm:py-4">
                <div className="min-w-0 flex-1">
                  {voucher && (
                    <p className="truncate text-xs font-semibold text-violet-700">−{rm(voucher.discount)} voucher {voucher.code}</p>
                  )}
                  {pointsToUse > 0 && (
                    <p className="truncate text-xs font-semibold text-emerald-600">−{rm(pointsToUse)} cashback applied</p>
                  )}
                  <p className="truncate text-xl font-extrabold">
                    {rm(payable)}
                    {pointsToUse > 0 && <span className="ml-1.5 text-sm font-semibold text-mute line-through">{rm(subtotal)}</span>}
                  </p>
                </div>
                <button disabled={busy || uploading || !proof || !qr} onClick={placeOrder} className="btn-primary shrink-0 px-5 sm:px-8 disabled:opacity-40">
                  {busy ? <Loader2 size={18} className="animate-spin" /> : <ShoppingBag size={18} />}
                  {busy ? "Placing…" : "Place order"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
