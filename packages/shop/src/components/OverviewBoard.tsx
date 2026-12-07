"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Banknote, ClipboardList, Package, Store } from "lucide-react";
import { shopApi } from "../lib/api";
import { rm, timeAgo } from "../lib/format";
import type { Overview } from "../lib/types";
import { ErrorNote, PageTitle, StatusPill } from "./ui";

type Revenue = { period: string; label: string; revenue: number; orders: number };

/** Server renders the first paint; SSE refreshes it live, with a 60s poll as backup. */
export function OverviewBoard({ initial }: { initial: Overview }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<"month" | "quarter" | "year">("month");
  const [revenue, setRevenue] = useState<Revenue | null>(null);

  useEffect(() => {
    let stop = false;
    shopApi<Revenue>(`/revenue?period=${period}`)
      .then((r) => !stop && setRevenue(r))
      .catch(() => !stop && setRevenue(null));
    return () => {
      stop = true;
    };
  }, [period]);

  useEffect(() => {
    const load = () =>
      shopApi<Overview>("/overview")
        .then((next) => {
          setData(next);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Refresh failed."));
    const source = new EventSource("/api/v1/shop/orders/events");
    const onEvent = (event: MessageEvent) => {
      if (event.data === "1" || event.type === "hello" || event.type === "resync") void load();
    };
    source.addEventListener("hello", onEvent);
    source.addEventListener("changed", onEvent);
    source.addEventListener("resync", onEvent);
    const timer = setInterval(load, 60000);
    return () => {
      source.close();
      clearInterval(timer);
    };
  }, []);

  const max = Math.max(1, ...data.week.map((d) => d.revenue), 0);
  const stats = [
    { label: "Revenue today", value: rm(data.todayRevenue), icon: Banknote, tone: "bg-emerald-50 text-emerald-600" },
    { label: "Orders today", value: data.todayOrders, icon: ClipboardList, tone: "bg-brand-50 text-brand-600" },
    { label: "In progress", value: data.activeOrders, icon: Package, tone: "bg-sky-50 text-sky-600", href: "/orders" },
    { label: "Shops · products", value: `${data.shopCount} · ${data.productCount}`, icon: Store, tone: "bg-violet-50 text-violet-600", href: "/shops" },
  ];

  return (
    <>
      <PageTitle title="Overview" subtitle="How your cafes are doing today" />
      <ErrorNote message={error} />
      {data.pendingOrders > 0 && (
        <Link href="/orders" className="mb-5 flex items-center justify-between rounded-2xl bg-ink px-5 py-4 text-white">
          <span className="font-semibold">{data.pendingOrders} new {data.pendingOrders === 1 ? "order is" : "orders are"} waiting to be accepted</span>
          <span className="rounded-xl bg-brand-500 px-3 py-1.5 text-sm font-bold">Open orders</span>
        </Link>
      )}
      <section className="card mb-5 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 lg:w-3/5">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-mute">Total revenue · {revenue ? revenue.label : "…"}</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight text-emerald-600">{revenue ? rm(revenue.revenue) : "—"}</p>
          <p className="mt-1 text-sm text-mute">{revenue ? `${revenue.orders} completed ${revenue.orders === 1 ? "order" : "orders"}` : "Loading…"} · cancelled excluded</p>
        </div>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as "month" | "quarter" | "year")}
          aria-label="Revenue period"
          className="input w-auto shrink-0 self-start font-semibold sm:self-auto"
        >
          <option value="month">This month</option>
          <option value="quarter">This quarter</option>
          <option value="year">This year</option>
        </select>
      </section>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tone, href }) => {
          const body = (
            <>
              <span className={`grid h-10 w-10 place-items-center rounded-xl ${tone}`}><Icon size={19} /></span>
              <p className="mt-4 text-2xl font-extrabold tracking-tight">{value}</p>
              <p className="text-sm text-mute">{label}</p>
            </>
          );
          return href ? <Link key={label} href={href} className="card p-5 transition hover:shadow-float">{body}</Link> : <div key={label} className="card p-5">{body}</div>;
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <section className="card p-6 lg:col-span-3">
          <h2 className="font-extrabold">Last 7 days</h2>
          <p className="text-sm text-mute">Revenue per day, cancelled orders excluded</p>
          <div className="mt-6 flex items-end gap-3">
            {data.week.map((d) => {
              const date = new Date(d.day + "T00:00:00");
              return (
                <div key={d.day} className="group flex flex-1 flex-col items-center gap-2">
                  <span className="text-[11px] font-semibold text-mute opacity-0 transition group-hover:opacity-100">{rm(d.revenue)}</span>
                  <div className="relative h-36 w-full">
                    <div className="absolute inset-x-0 bottom-0 rounded-t-lg bg-brand-500/85 transition group-hover:bg-brand-500" style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%` }} title={`${d.orders} orders`} />
                  </div>
                  <span className="text-xs font-semibold text-mute">{date.toLocaleDateString("en-MY", { weekday: "short" })}</span>
                </div>
              );
            })}
          </div>
        </section>
        <section className="card p-6 lg:col-span-2">
          <h2 className="font-extrabold">Best sellers</h2>
          {data.topProducts.length === 0 ? (
            <p className="mt-4 text-sm text-mute">No orders yet.</p>
          ) : (
            <ol className="mt-4 space-y-3">
              {data.topProducts.map((p, i) => (
                <li key={p.name} className="flex items-center gap-3 text-sm">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-stone-100 text-xs font-bold">{i + 1}</span>
                  <span className="flex-1 font-semibold">{p.name}</span>
                  <span className="text-mute">{p.qty} sold</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section className="card mt-6 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4">
          <h2 className="font-extrabold">Recent orders</h2>
          <Link href="/orders" className="text-sm font-bold text-brand-600">See all</Link>
        </div>
        {data.recentOrders.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-mute">Orders will appear here as customers check out.</p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {data.recentOrders.map((o) => (
              <div key={o.id} className="flex items-center gap-4 px-6 py-3.5 text-sm">
                <span className="w-24 font-mono font-bold">{o.id}</span>
                <span className="hidden flex-1 truncate text-mute sm:block">{o.shopName}</span>
                <span className="flex-1 truncate sm:flex-none sm:w-32">{o.customerName}</span>
                <span className="w-20 text-right font-bold">{rm(o.total)}</span>
                <span className="hidden w-20 text-right text-mute md:block">{timeAgo(o.createdAt)}</span>
                <StatusPill status={o.status} type={o.type} />
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
