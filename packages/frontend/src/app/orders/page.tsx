"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Receipt } from "lucide-react";
import { api } from "../../lib/api";
import { rememberedOrders } from "../../lib/cart";
import { rm, timeAgo } from "../../lib/format";
import { STATUS } from "../../lib/status";
import type { Order } from "../../lib/types";
import { Img } from "../../components/Img";

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const ids = rememberedOrders();
    if (!ids.length) return setOrders([]);
    api<Order[]>(`/v1/orders?ids=${ids.map(encodeURIComponent).join(",")}`)
      .then(setOrders)
      .catch((e) => setError(e.message));
  }, []);

  const active = orders?.filter((o) => ["pending", "preparing", "ready"].includes(o.status)) ?? [];
  const past = orders?.filter((o) => !["pending", "preparing", "ready"].includes(o.status)) ?? [];

  return (
    <main className="mx-auto max-w-2xl px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-28 md:pt-8">
      <h1 className="text-2xl font-extrabold tracking-tight">Your orders</h1>
      {error && <p className="mt-6 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
      {orders === null && !error && <div className="mt-6 space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-3xl bg-white" />)}</div>}
      {orders?.length === 0 && (
        <div className="flex flex-col items-center pt-20 text-center">
          <span className="grid h-24 w-24 place-items-center rounded-full bg-brand-50 text-brand-500"><Receipt size={40} strokeWidth={1.6} /></span>
          <h2 className="mt-6 text-xl font-extrabold">No orders yet</h2>
          <p className="mt-2 text-mute">Orders you place on this device show up here.</p>
          <Link href="/" className="btn-primary mt-8 px-8">Start an order</Link>
        </div>
      )}
      {active.length > 0 && <OrderGroup title="In progress" orders={active} />}
      {past.length > 0 && <OrderGroup title="Past orders" orders={past} />}
    </main>
  );
}

function OrderGroup({ title, orders }: { title: string; orders: Order[] }) {
  return (
    <section className="mt-6">
      <h2 className="text-sm font-bold tracking-wide text-mute uppercase">{title}</h2>
      <div className="mt-3 space-y-3">
        {orders.map((o) => (
          <Link key={o.id} href={`/orders/${o.id}`} className="flex gap-4 rounded-3xl bg-white p-4 shadow-card transition hover:shadow-float">
            <Img src={o.shopLogo} alt="" className="h-14 w-14 shrink-0 rounded-2xl" iconSize={20} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate font-extrabold">{o.shopName}</p>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS[o.status].tone}`}>{STATUS[o.status].label}</span>
              </div>
              <p className="mt-0.5 truncate text-sm text-mute">{o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
              <p className="mt-1 text-sm"><span className="font-bold">{rm(o.total)}</span> <span className="text-mute">· {timeAgo(o.createdAt)} · {o.id}</span></p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
