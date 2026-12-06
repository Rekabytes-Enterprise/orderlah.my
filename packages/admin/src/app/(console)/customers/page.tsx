import { day, rm } from "../../../lib/format";
import { serverApi } from "../../../lib/admin.server";
import type { AdminCustomer } from "../../../lib/types";
import { Empty, PageTitle } from "../../../components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const customers = await serverApi<AdminCustomer[]>(`/customers${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const outstanding = customers.reduce((sum, c) => sum + c.pointsBalance, 0);
  return (
    <>
      <PageTitle title="Customers" subtitle={`${customers.length} shown${customers.length === 200 ? " (top 200 by wallet)" : ""} · ${outstanding.toLocaleString("en-MY")} points in these wallets.`} />
      <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={q} placeholder="name or email" className="input w-64" maxLength={80} />
        <button className="btn-dark px-4">Search</button>
        {q && <a href="/customers" className="btn-ghost px-4">Clear</a>}
      </form>
      {customers.length === 0 ? (
        <Empty title="No customers match" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Customer</th><th>Email</th><th className="text-right">Wallet</th><th className="text-right">Orders</th><th className="text-right">Spent</th><th>Joined</th></tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="font-bold">{c.name}</td>
                  <td className="text-mute">{c.email ?? "—"}</td>
                  <td className="text-right">
                    <p className="font-bold text-emerald-600">{c.pointsBalance.toLocaleString("en-MY")} pts</p>
                    <p className="text-[11px] text-mute">worth {rm(c.pointsBalance)}</p>
                  </td>
                  <td className="text-right">{c.orders}</td>
                  <td className="text-right font-bold">{rm(c.spent)}</td>
                  <td className="text-mute">{day(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
