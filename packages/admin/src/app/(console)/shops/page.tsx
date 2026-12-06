import { serverApi } from "../../../lib/admin.server";
import { day, rm } from "../../../lib/format";
import type { AdminShop } from "../../../lib/types";
import { Empty, PageTitle } from "../../../components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shops" };

export default async function Page() {
  const shops = await serverApi<AdminShop[]>("/shops");
  return (
    <>
      <PageTitle title="Shops" subtitle={`${shops.length} on the platform, ranked by settled revenue.`} />
      {shops.length === 0 ? (
        <Empty title="No shops yet" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Shop</th><th>Seller</th><th className="text-right">Products</th><th className="text-right">Orders</th><th className="text-right">Revenue</th><th>State</th><th>Since</th></tr>
            </thead>
            <tbody>
              {shops.map((s) => (
                <tr key={s.id}>
                  <td>
                    <p className="font-bold">{s.name}</p>
                    <p className="text-xs text-mute">/{s.slug}</p>
                  </td>
                  <td>
                    {s.sellerName ? (
                      <>
                        <p className="font-semibold">{s.sellerName}</p>
                        <p className="text-xs text-mute">{s.sellerEmail}</p>
                      </>
                    ) : (
                      <span className="text-mute">—</span>
                    )}
                  </td>
                  <td className="text-right">{s.productCount}</td>
                  <td className="text-right">{s.orderCount}</td>
                  <td className="text-right font-bold">{rm(s.revenue)}</td>
                  <td>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${s.isOpen ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {s.isOpen ? "open" : "closed"}
                    </span>
                  </td>
                  <td className="text-mute">{day(s.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
