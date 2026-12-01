"use client";
import { useEffect } from "react";
import { X } from "lucide-react";
import type { OrderStatus } from "../lib/types";

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-mute">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${checked ? "bg-emerald-500" : "bg-stone-300"}`}
    >
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}

export function Drawer({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fade" onMouseDown={onClose}>
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-float animate-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full hover:bg-stone-100"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="border-t border-line px-6 py-4 pb-[max(env(safe-area-inset-bottom),1rem)]">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, body, confirm, onConfirm, onCancel, busy }: { title: string; body: string; confirm: string; onConfirm: () => void; onCancel: () => void; busy?: boolean }) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4 animate-fade" onMouseDown={onCancel}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-float" onMouseDown={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-extrabold">{title}</h3>
        <p className="mt-2 text-sm text-mute">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button onClick={onCancel} className="btn-ghost">Keep it</button>
          <button onClick={onConfirm} disabled={busy} className="btn bg-rose-600 text-white hover:bg-rose-700">{confirm}</button>
        </div>
      </div>
    </div>
  );
}

export const STATUS_STYLE: Record<OrderStatus, { label: string; tone: string }> = {
  pending: { label: "New", tone: "bg-amber-100 text-amber-800" },
  preparing: { label: "Preparing", tone: "bg-sky-100 text-sky-800" },
  ready: { label: "Ready", tone: "bg-emerald-100 text-emerald-800" },
  completed: { label: "Completed", tone: "bg-stone-100 text-stone-600" },
  cancelled: { label: "Cancelled", tone: "bg-rose-100 text-rose-700" },
};

// Delivery orders use courier wording, matching what the customer sees.
const DELIVERY_LABEL: Record<OrderStatus, string> = {
  pending: "New",
  preparing: "Preparing",
  ready: "Out for delivery",
  completed: "Delivered",
  cancelled: "Cancelled",
};

export function StatusPill({ status, type }: { status: OrderStatus; type?: "pickup" | "dine_in" | "delivery" }) {
  const s = STATUS_STYLE[status];
  const label = type === "delivery" ? DELIVERY_LABEL[status] : s.label;
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${s.tone}`}>{label}</span>;
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700">{message}</p>;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <p className="font-bold">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-mute">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
