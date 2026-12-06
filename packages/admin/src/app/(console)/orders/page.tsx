import { clock, rm, timeAgo } from "../../../lib/format";
import { serverApi } from "../../../lib/admin.server";
import type { AdminOrder, AdminShop, OrderStatus } from "../../../lib/types";
import { Empty, PageTitle, StatusPill } from "../../../components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orders" };

const STATUSES: (OrderStatus | "all")[] = ["all", "pending", "preparing", "ready", "completed", "cancelled"];

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; shopId?: string; q?: string }> }) {
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status as OrderStatus | "all") ? (sp.status ?? "all") : "all";
  const shopId = /^\d{1,6}$/.test(sp.shopId ?? "") ? sp.shopId! : "";
  const q = (sp.q ?? "").slice(0, 80);

  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (shopId) params.set("shopId", shopId);
  if (q) params.set("q", q);
  const [orders, shops] = await Promise.all([
    serverApi<AdminOrder[]>(`/orders?${params.toString()}`),
    serverApi<AdminShop[]>("/shops"),
  ]);

  return (
    <>
      <PageTitle title="Orders" subtitle={`${orders.length} shown${orders.length === 100 ? " (newest 100)" : ""}.`} />
      <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
        <select name="status" defaultValue={status} className="input w-auto">
          {STATUSES.map((s) => <option key={s} value={s}>{s === "all" ? "All statuses" : s}</option>)}
        </select>
        <select name="shopId" defaultValue={shopId} className="input w-auto">
          <option value="">All shops</option>
          {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input name="q" defaultValue={q} placeholder="code, name or phone" className="input w-56" maxLength={80} />
        <button className="btn-dark px-4">Filter</button>
        {(status !== "all" || shopId || q) && <a href="/orders" className="btn-ghost px-4">Clear</a>}
      </form>
      {orders.length === 0 ? (
        <Empty title="No orders match" body="Try a different status, shop or search." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Code</th><th>Shop</th><th>Customer</th><th>Items</th><th className="text-right">Payable</th><th>Status</th><th>Payment</th><th>Placed</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="font-mono font-bold">{o.code}</td>
                  <td>{o.shopName}</td>
                  <td>
                    <p className="font-semibold">{o.customerName}</p>
                    <p className="text-xs text-mute">{o.customerPhone}</p>
                  </td>
                  <td className="max-w-56 truncate text-mute">{o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</td>
                  <td className="text-right">
                    <p className="font-bold">{rm(o.payable)}</p>
                    {o.pointsDiscount > 0 && <p className="text-[11px] font-semibold text-emerald-600">cashback −{rm(o.pointsDiscount)}</p>}
                  </td>
                  <td><StatusPill status={o.status} /></td>
                  <td>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${o.paymentStatus === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {o.paymentStatus}
                    </span>
                  </td>
                  <td className="text-mute" title={clock(o.createdAt)}>{timeAgo(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
