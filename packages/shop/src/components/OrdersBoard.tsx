"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Check, ChefHat, Clock, Gift, MessageSquareText, Paperclip, Phone, Store, Truck, Utensils, X } from "lucide-react";
import { shopApi } from "../lib/api";
import { clock, rm, timeAgo } from "../lib/format";
import type { Order, OrderStatus, Shop } from "../lib/types";
import { Confirm, Empty, ErrorNote, PageTitle, StatusPill } from "./ui";

const TABS = [
  { id: "active", label: "In progress" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
  { id: "", label: "All" },
];

const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string; icon: typeof Check; style: string }>> = {
  pending: { to: "preparing", label: "Accept and prepare", icon: ChefHat, style: "btn-primary" },
  preparing: { to: "ready", label: "Mark ready", icon: BellRing, style: "btn bg-emerald-600 text-white hover:bg-emerald-700" },
  ready: { to: "completed", label: "Complete", icon: Check, style: "btn-dark" },
};

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.18].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.16);
    });
  } catch {}
}

/** First page arrives server-rendered; the 5s poll and chime stay client-side. */
export function OrdersBoard({ initialShops, initialOrders }: { initialShops: Shop[]; initialOrders: Order[] }) {
  const [tab, setTab] = useState("active");
  const [shopId, setShopId] = useState(0);
  const [shops] = useState(initialShops);
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [cancelling, setCancelling] = useState<Order | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  // Orders already on the first page must not chime when the poll starts.
  const seen = useRef<Set<string> | null>(new Set(initialOrders.filter((o) => o.status === "pending").map((o) => o.id)));
  const mounted = useRef(false);

  const load = useCallback(async () => {
    try {
      const list = await shopApi<Order[]>(`/orders?status=${tab}&shopId=${shopId}`);
      // Flash and chime for orders that arrived since the last refresh.
      const pendingIds = list.filter((o) => o.status === "pending").map((o) => o.id);
      if (seen.current) {
        const added = pendingIds.filter((id) => !seen.current!.has(id));
        if (added.length) {
          beep();
          setFresh(new Set(added));
        }
      }
      seen.current = new Set([...(seen.current ?? []), ...pendingIds]);
      setOrders(list);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load orders.");
    }
  }, [tab, shopId]);

  // Always call the latest load() from the long-lived SSE handler.
  const loadRef = useRef(load);
  loadRef.current = load;

  // Refetch on tab/shop change, but not on first mount (the server sent it).
  useEffect(() => {
    if (mounted.current) {
      setOrders([]);
      load();
    }
    mounted.current = true;
  }, [load]);

  // Live board over SSE: refetch when any of this seller's orders changes.
  useEffect(() => {
    const source = new EventSource("/api/v1/shop/orders/events");
    const onEvent = (event: MessageEvent) => {
      if (event.data === "1" || event.type === "hello" || event.type === "resync") void loadRef.current();
    };
    source.addEventListener("hello", onEvent);
    source.addEventListener("changed", onEvent);
    source.addEventListener("resync", onEvent);
    source.onerror = () => setError(""); // EventSource reconnects by itself.
    return () => source.close();
  }, []);

  async function update(order: Order, patch: { status?: OrderStatus; paymentStatus?: "paid" | "unpaid" }) {
    setBusy(order.id);
    try {
      const next = await shopApi<Order>(`/orders/${order.id}`, "PATCH", patch);
      setOrders((list) => list.map((o) => (o.id === next.id ? next : o)));
      setFresh((f) => { const n = new Set(f); n.delete(order.id); return n; });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusy("");
      setCancelling(null);
    }
  }

  return (
    <>
      <PageTitle
        title="Orders"
        subtitle="Live updates. New orders chime."
        action={
          <select
            value={shopId}
            onChange={(e) => {
              setShopId(Number(e.target.value));
              setOrders([]);
            }}
            className="input w-auto min-w-48"
          >
            <option value={0}>All shops</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        }
      />
      <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => { setTab(t.id); setOrders([]); }} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${tab === t.id ? "bg-ink text-white" : "bg-white text-stone-600 shadow-card hover:text-ink"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <ErrorNote message={error} />
      {orders.length === 0 && !error && <Empty title={tab === "active" ? "No orders in progress" : "Nothing here yet"} body="New orders from the shop appear here automatically." />}
      {orders.length > 0 && (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {orders.map((o) => {
            const rawNext = NEXT[o.status];
            const next = rawNext && o.type === "delivery" && rawNext.to === "completed"
              ? { ...rawNext, label: "Mark delivered" }
              : rawNext && o.type === "delivery" && rawNext.to === "ready"
                ? { ...rawNext, label: "Out for delivery" }
                : rawNext;
            const late = o.status !== "completed" && o.status !== "cancelled" && Date.now() / 1000 > o.createdAt + o.prepTimeMin * 60;
            return (
              <article key={o.id} className={`card flex flex-col overflow-hidden ${fresh.has(o.id) ? "animate-flash ring-2 ring-brand-500" : ""}`}>
                <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
                  <div>
                    <p className="font-mono text-lg font-extrabold">{o.code}</p>
                    <p className="mt-0.5 text-xs text-mute">{o.shopName} · {clock(o.createdAt)} · {timeAgo(o.createdAt)}</p>
                  </div>
                  <StatusPill status={o.status} type={o.type} />
                </header>
                <div className="flex flex-wrap gap-2 px-5 pt-4 text-xs font-semibold">
                  <span className="inline-flex max-w-full items-center gap-1 rounded-lg bg-stone-100 px-2 py-1">
                    {o.type === "dine_in"
                      ? <><Utensils size={13} /> Table {o.tableNo}</>
                      : o.type === "delivery"
                        ? <><Truck size={13} /> <span className="max-w-40 truncate">{o.deliveryAddress}</span></>
                        : <><Store size={13} /> Pickup</>}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1">{o.customerName}</span>
                  {o.pointsDiscount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-700">−{rm(o.pointsDiscount)} loyalty</span>
                  )}
                  <a href={`tel:${o.customerPhone}`} className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1 hover:bg-stone-200"><Phone size={12} /> {o.customerPhone}</a>
                  {late && <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-rose-700"><Clock size={12} /> Past {o.prepTimeMin} min</span>}
                </div>
                <ul className="space-y-2 px-5 py-4 text-sm">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex gap-2">
                      <span className="w-7 font-extrabold text-brand-600">{i.qty}x</span>
                      <span className="flex-1">
                        <span className="font-semibold">{i.name}</span>
                        {i.note && <span className="block text-xs font-semibold text-amber-700">{i.note}</span>}
                      </span>
                      <span className="text-mute">{rm(i.price * i.qty)}</span>
                    </li>
                  ))}
                </ul>
                {o.note && (
                  <div className="mx-5 mb-4 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-700"><MessageSquareText size={13} /> Customer note</p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-sm">{o.note}</p>
                  </div>
                )}
                <footer className="mt-auto border-t border-line px-5 py-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-extrabold">{o.pointsDiscount > 0 ? rm(o.payable) : rm(o.total)}{o.pointsDiscount > 0 && <span className="ml-1 text-xs font-semibold text-mute line-through">{rm(o.total)}</span>}</span>
                    <span className="flex items-center gap-2">
                    {o.paymentProof && (
                      <a href={o.paymentProof} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-100">
                        <Paperclip size={12} /> Receipt
                      </a>
                    )}
                    <button
                      disabled={busy === o.id || o.status === "cancelled"}
                      onClick={() => update(o, { paymentStatus: o.paymentStatus === "paid" ? "unpaid" : "paid" })}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${o.paymentStatus === "paid" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}
                    >
                      {o.paymentStatus === "paid" ? "Paid" : "Mark as paid"}
                    </button>
                    </span>
                  </div>
                  {o.pointsDiscount > 0 && (
                    <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                      <Gift size={13} /> Cashback used −{rm(o.pointsDiscount)} ({o.pointsUsed.toLocaleString("en-MY")} pts) · confirm {rm(o.payable)}, not {rm(o.total)}
                    </p>
                  )}
                  {(next || o.status === "pending" || o.status === "preparing") && (
                    <div className="mt-3 flex gap-2">
                      {next && (
                        <button disabled={busy === o.id} onClick={() => update(o, { status: next.to })} className={`${next.style} flex-1`}>
                          <next.icon size={16} /> {next.label}
                        </button>
                      )}
                      {(o.status === "pending" || o.status === "preparing") && (
                        <button disabled={busy === o.id} onClick={() => setCancelling(o)} aria-label="Cancel order" className="btn-ghost px-3 text-rose-600"><X size={16} /></button>
                      )}
                    </div>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}
      {cancelling && (
        <Confirm
          title={`Cancel ${cancelling.code}?`}
          body={`${cancelling.customerName} will see that the order was cancelled. This cannot be undone.`}
          confirm="Cancel order"
          busy={busy === cancelling.id}
          onCancel={() => setCancelling(null)}
          onConfirm={() => update(cancelling, { status: "cancelled" })}
        />
      )}
    </>
  );
}
