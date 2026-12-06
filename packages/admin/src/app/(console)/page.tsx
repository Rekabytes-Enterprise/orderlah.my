import Link from "next/link";
import { serverApi } from "../../lib/admin.server";
import { rm, timeAgo } from "../../lib/format";
import type { AdminOverview } from "../../lib/types";
import { PageTitle, Stat, StatusPill } from "../../components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function Page() {
  const data = await serverApi<AdminOverview>("/overview");
  const t = data.totals;
  const maxWeek = Math.max(1, ...data.week.map((w) => w.revenue));
  return (
    <>
      <PageTitle title="Platform dashboard" subtitle="Every shop, order and wallet on orderlah.my." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Revenue today" value={rm(t.revenueToday)} sub="completed orders" tone="text-brand-600" />
        <Stat label="Revenue all time" value={rm(t.revenueAll)} sub={`${t.orders - t.cancelledOrders} settled orders`} />
        <Stat label="Active orders" value={String(t.activeOrders)} sub="pending · preparing · ready" />
        <Stat label="Orders total" value={String(t.orders)} sub={`${t.cancelledOrders} cancelled`} />
        <Stat label="Shops" value={String(t.shops)} sub={`${t.sellers} sellers`} />
        <Stat label="Products" value={String(t.products)} />
        <Stat label="Customers" value={String(t.customers)} />
        <Stat label="Cashback outstanding" value={String(t.pointsOutstanding)} sub={`pts · issued ${t.pointsIssued} · redeemed ${t.pointsRedeemed}`} />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-extrabold">Last 7 days</h2>
          <ul className="mt-4 space-y-2.5">
            {data.week.map((w) => (
              <li key={w.day} className="flex items-center gap-3 text-sm">
                <span className="w-20 shrink-0 text-mute">{w.day.slice(5)}</span>
                <span className="h-5 flex-1 overflow-hidden rounded-full bg-stone-100">
                  <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.max(2, (w.revenue / maxWeek) * 100)}%` }} />
                </span>
                <span className="w-24 shrink-0 text-right font-bold">{rm(w.revenue)}</span>
                <span className="w-12 shrink-0 text-right text-mute">{w.orders} ord</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="font-extrabold">Top shops by revenue</h2>
          <table className="table mt-3">
            <thead><tr><th>Shop</th><th className="text-right">Orders</th><th className="text-right">Revenue</th></tr></thead>
            <tbody>
              {data.topShops.map((s) => (
                <tr key={s.id}>
                  <td className="font-semibold">{s.name}</td>
                  <td className="text-right text-mute">{s.orders}</td>
                  <td className="text-right font-bold">{rm(s.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Recent orders</h2>
          <Link href="/orders" className="text-sm font-bold text-brand-600">All orders →</Link>
        </div>
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Code</th><th>Shop</th><th>Customer</th><th>Type</th><th className="text-right">Payable</th><th>Status</th><th>Placed</th></tr>
            </thead>
            <tbody>
              {data.recentOrders.map((o) => (
                <tr key={o.id}>
                  <td className="font-mono font-bold">{o.code}</td>
                  <td>{o.shopName}</td>
                  <td>{o.customerName}</td>
                  <td className="text-mute">{o.type.replace("_", " ")}</td>
                  <td className="text-right font-bold">
                    {rm(o.payable)}
                    {o.pointsDiscount > 0 && <span className="ml-1 text-[11px] font-semibold text-emerald-600">−{rm(o.pointsDiscount)}</span>}
                  </td>
                  <td><StatusPill status={o.status} /></td>
                  <td className="text-mute">{timeAgo(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
