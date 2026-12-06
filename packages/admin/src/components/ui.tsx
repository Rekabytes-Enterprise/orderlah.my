import type { OrderStatus } from "../lib/types";

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-0.5 text-sm text-mute">{subtitle}</p>}
    </div>
  );
}

export function Stat({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-mute">{label}</p>
      <p className={`mt-1.5 text-2xl font-extrabold tracking-tight ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-mute">{sub}</p>}
    </div>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="card p-10 text-center">
      <p className="font-bold">{title}</p>
      {body && <p className="mt-1 text-sm text-mute">{body}</p>}
    </div>
  );
}

const STATUS_TONE: Record<OrderStatus, string> = {
  pending: "bg-amber-50 text-amber-700",
  preparing: "bg-sky-50 text-sky-700",
  ready: "bg-emerald-50 text-emerald-700",
  completed: "bg-stone-100 text-stone-600",
  cancelled: "bg-rose-50 text-rose-700",
};

export function StatusPill({ status }: { status: OrderStatus }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_TONE[status]}`}>{status}</span>;
}
