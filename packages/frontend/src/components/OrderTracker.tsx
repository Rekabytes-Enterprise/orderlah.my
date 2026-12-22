"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Camera, Check, ChefHat, CircleCheckBig, Clock, Gift, MapPin, PartyPopper, Receipt, X, XCircle, ZoomIn } from "lucide-react";
import { api } from "../lib/api";
import { clock, rm } from "../lib/format";
import { STEPS, statusInfo } from "../lib/status";
import type { Order } from "../lib/types";
import { Img } from "./Img";
import { PageHeader } from "./PageHeader";

const ICONS = { pending: Receipt, preparing: ChefHat, ready: CircleCheckBig, completed: PartyPopper, cancelled: XCircle };

/** First state is server-rendered; this only keeps following it until done. */
export function OrderTracker({ initial, placed }: { initial: Order; placed: boolean }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");
  const [full, setFull] = useState<string | null>(null);

  // Live status over SSE: the backend pings when this order changes, then we
  // refetch the full row through the same REST endpoint. EventSource
  // reconnects on its own; a terminal status closes the stream.
  useEffect(() => {
    if (order.status === "completed" || order.status === "cancelled") return;
    const source = new EventSource(`/api/v1/orders/${encodeURIComponent(initial.code)}/events`);
    const refetch = async () => {
      try {
        const next = await api<Order>(`/v1/orders/${encodeURIComponent(initial.code)}`);
        setOrder(next);
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not refresh this order.");
      }
    };
    source.addEventListener("hello", refetch);
    source.addEventListener("changed", (event) => {
      if ((event as MessageEvent).data === "1") void refetch();
    });
    source.addEventListener("resync", refetch);
    source.onerror = () => setError(""); // EventSource keeps retrying on its own.
    return () => source.close();
  }, [initial.code, order.status]);

  const info = statusInfo(order);
  const Icon = ICONS[order.status];
  const step = STEPS.indexOf(order.status);
  const readyBy = order.createdAt + order.prepTimeMin * 60;

  return (
    <>
      <PageHeader title={`Order ${order.code}`} subtitle={order.shopName} back="/orders" />
      <main className="mx-auto max-w-2xl px-4 pt-4 pb-16">
        {placed && order.status === "pending" && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 animate-pop">
            <Check size={18} className="mt-0.5 shrink-0" />
            <div>
              <p>Order placed. Keep this page open to follow along.</p>
              {order.pointsEarned === 0 && (
                <p className="mt-0.5 text-xs font-bold text-emerald-700">
                  This order earns +{Math.floor(order.payable / 100) * 2} points when completed.
                </p>
              )}
            </div>
          </div>
        )}
        <section className={`relative overflow-hidden rounded-[28px] p-6 text-white shadow-float ${order.status === "cancelled" ? "bg-stone-700" : order.status === "ready" ? "bg-gradient-to-br from-emerald-500 to-teal-600" : "bg-gradient-to-br from-brand-500 to-rose-500"}`}>
          <Icon size={120} strokeWidth={1} className="absolute -right-4 -bottom-6 text-white/15" />
          <p className="text-sm font-semibold text-white/80">
            {order.type === "dine_in" ? `Dine-in · Table ${order.tableNo}` : order.type === "delivery" ? "Delivery" : "Self pickup"}
          </p>
          {order.type === "delivery" && order.deliveryAddress && (
            <p className="mt-1 flex items-start gap-1.5 text-sm text-white/90">
              <MapPin size={15} className="mt-0.5 shrink-0" /> {order.deliveryAddress}
            </p>
          )}
          <h2 className="mt-1 text-3xl font-extrabold tracking-tight">{info.headline}</h2>
          <p className="mt-1 max-w-[80%] text-white/90">{info.detail}</p>
          {(order.status === "pending" || order.status === "preparing") && (
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-sm font-bold">
              <Clock size={15} /> Ready around {clock(readyBy)}
            </p>
          )}
          <div className="mt-5 rounded-2xl bg-white/15 p-4 backdrop-blur">
            <p className="text-xs font-semibold tracking-wider text-white/75 uppercase">Order code</p>
            <p className="font-mono text-3xl font-extrabold tracking-[0.15em]">{order.code}</p>
          </div>
        </section>

        {order.status === "completed" && order.deliveryPhotos.length > 0 && (
          <section className="mt-4 rounded-3xl bg-white p-5 shadow-card">
            <h3 className="flex items-center gap-2 font-extrabold"><Camera size={18} className="text-brand-600" /> Proof of delivery</h3>
            <p className="mt-1 text-xs text-mute">
              Photographed by the shop when your order left · {order.deliveryPhotos.length} {order.deliveryPhotos.length === 1 ? "photo" : "photos"}
            </p>
            <div className={`mt-3 grid gap-2 ${order.deliveryPhotos.length > 1 ? "grid-cols-2" : ""}`}>
              {order.deliveryPhotos.map((p) => (
                <button key={p} onClick={() => setFull(p)} className="group relative block overflow-hidden rounded-2xl">
                  <Img src={p} alt="Delivery photo" className={`w-full ${order.deliveryPhotos.length > 1 ? "h-40" : "h-56"}`} />
                  <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/60 to-transparent px-3 pb-2 pt-6 text-[11px] font-bold text-white">
                    <ZoomIn size={13} /> Tap to view full size
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {order.status !== "cancelled" && (
          <ol className="mt-5 grid grid-cols-4 gap-2">
            {STEPS.map((s, i) => (
              <li key={s} className="text-center">
                <div className={`h-1.5 rounded-full transition-colors duration-700 ${i <= step ? "bg-brand-500" : "bg-stone-200"}`} />
                <p className={`mt-2 text-[11px] font-bold ${i <= step ? "text-ink" : "text-stone-400"}`}>{statusInfo({ status: s, type: order.type }).label}</p>
              </li>
            ))}
          </ol>
        )}

        <section className="mt-5 rounded-3xl bg-white p-5 shadow-card">
          <Link href={`/shop/${order.shopSlug}`} className="flex items-center gap-3">
            <Img src={order.shopLogo} alt="" className="h-12 w-12 rounded-2xl" iconSize={18} />
            <div className="min-w-0">
              <p className="font-extrabold">{order.shopName}</p>
              <p className="flex items-center gap-1 truncate text-sm text-mute"><MapPin size={13} /> {order.shopAddress}</p>
            </div>
          </Link>
          <ul className="mt-5 space-y-3 border-t border-line pt-4 text-sm">
            {order.items.map((i) => (
              <li key={i.id} className="flex gap-3">
                <span className="w-7 font-bold text-brand-600">{i.qty}x</span>
                <span className="flex-1">
                  {i.name}
                  {i.picks.map((p) => <span key={`${p.choiceId}-${p.productId}`} className="block text-xs text-mute">{p.qty * i.qty}x {p.name}</span>)}
                  {i.note && <span className="block text-xs text-mute">{i.note}</span>}
                </span>
                <span className="font-semibold">{rm(i.price * i.qty)}</span>
              </li>
            ))}
          </ul>
          {order.note && <p className="mt-4 rounded-2xl bg-canvas px-4 py-3 text-sm text-stone-600">“{order.note}”</p>}
          <div className="mt-4 space-y-1.5 border-t border-dashed border-line pt-4 text-sm">
            {order.voucherCode && (
              <div className="flex justify-between text-sm">
                <span className="font-semibold text-violet-700">Voucher {order.voucherCode}</span>
                <span className="font-bold text-violet-700">−{rm(order.voucherDiscount)}</span>
              </div>
            )}
            {order.pointsDiscount > 0 && (
              <>
                <div className="flex justify-between"><span className="text-emerald-700">Loyalty redeemed</span><span className="font-semibold text-emerald-700">−{rm(order.pointsDiscount)}</span></div>
                <div className="flex justify-between"><span className="text-mute">Payable</span><span className="font-semibold">{rm(order.payable)}</span></div>
              </>
            )}
            <div className="flex justify-between"><span className="text-mute">Payment</span><span className="font-semibold">
              {order.paymentStatus === "paid"
                ? "Paid ✓"
                : order.paymentProof
                  ? <Link href={order.paymentProof} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">Receipt attached · confirming</Link>
                  : "Pay at counter"}
            </span></div>
            <div className="flex justify-between text-base font-extrabold"><span>Total</span><span>{rm(order.total)}</span></div>
          </div>
        </section>
        {order.status === "completed" && order.pointsEarned > 0 && (
          <section className="mt-4 flex items-center gap-4 rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-600 p-5 text-white shadow-float animate-pop">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/20"><Gift size={24} /></span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-white/80">Cashback received</p>
              <p className="text-xl font-extrabold">
                +{order.pointsEarned} points <span className="text-sm font-semibold text-white/85">(RM {(order.pointsEarned / 100).toFixed(2)})</span>
              </p>
              <Link href="/profile" className="text-xs font-bold underline-offset-2 hover:underline">View your wallet →</Link>
            </div>
          </section>
        )}
        <p className="mt-4 text-center text-xs text-mute">Placed at {clock(order.createdAt)} by {order.customerName}</p>
        {error && <p className="mt-2 text-center text-xs text-rose-600">{error}</p>}
      </main>
      {full && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4 animate-fade" onClick={() => setFull(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={full} alt="Delivery photo" className="max-h-[85vh] max-w-full rounded-2xl bg-white object-contain shadow-float" />
          <button aria-label="Close" onClick={() => setFull(null)} className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink">
            <X size={18} />
          </button>
        </div>
      )}
    </>
  );
}
