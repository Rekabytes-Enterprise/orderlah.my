import { cookies } from "next/headers";
import Link from "next/link";
import { Camera, Image as ImageIcon, Receipt } from "lucide-react";
import { customerToken } from "../../lib/auth.server";
import { getMyOrders, getOrders } from "../../lib/server";
import { rm, timeAgo } from "../../lib/format";
import { statusInfo } from "../../lib/status";
import type { Order } from "../../lib/types";
import { Img } from "../../components/Img";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your orders" };

export default async function OrdersPage() {
  // Signed in: the backend returns this customer's whole history.
  // Anonymous (development fallback): use the device's remembered ids.
  const token = await customerToken();
  let orders: Order[];
  if (token) {
    orders = await getMyOrders(token).catch(() => [] as Order[]);
  } else {
    const raw = (await cookies()).get("orderlah.orders")?.value ?? "";
    const ids = raw.split(",").map((s) => decodeURIComponent(s)).filter((s) => /^(CF-[A-Z0-9-]{4,20}|[A-Z]{2,3}\d{3,10})$/.test(s)).slice(0, 50);
    orders = await getOrders(ids).catch(() => [] as Order[]);
  }

  const active = orders.filter((o) => ["pending", "preparing", "ready"].includes(o.status));
  const past = orders.filter((o) => !["pending", "preparing", "ready"].includes(o.status));

  return (
    <main className="mx-auto max-w-2xl px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-28 md:pt-8">
      <h1 className="text-2xl font-extrabold tracking-tight">Your orders</h1>
      {orders.length === 0 && (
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
            <div className="relative shrink-0">
              <Img src={o.shopLogo} alt="" className="h-14 w-14 rounded-2xl" iconSize={20} />
              {o.deliveryPhotos.length > 0 && (
                <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-white"><Camera size={12} /></span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate font-extrabold">{o.shopName}</p>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${statusInfo(o).tone}`}>{statusInfo(o).label}</span>
              </div>
              <p className="mt-0.5 truncate text-sm text-mute">{o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
              <p className="mt-1 text-sm"><span className="font-bold">{rm(o.total)}</span> <span className="text-mute">· {timeAgo(o.createdAt)} · {o.code}</span></p>
              {o.deliveryPhotos.length > 0 && (
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                  <ImageIcon size={12} /> {o.deliveryPhotos.length} delivery {o.deliveryPhotos.length === 1 ? "photo" : "photos"} inside
                </p>
              )}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
