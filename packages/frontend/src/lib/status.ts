import type { OrderStatus } from "./types";

export const STATUS: Record<OrderStatus, { label: string; tone: string; headline: string; detail: string }> = {
  pending: { label: "Sent", tone: "bg-amber-50 text-amber-700", headline: "Order sent", detail: "Waiting for the cafe to accept it." },
  preparing: { label: "Preparing", tone: "bg-sky-50 text-sky-700", headline: "Being prepared", detail: "The barista is on it." },
  ready: { label: "Ready", tone: "bg-emerald-50 text-emerald-700", headline: "Ready to collect", detail: "Head to the counter and show your order code." },
  completed: { label: "Completed", tone: "bg-stone-100 text-stone-600", headline: "Enjoy!", detail: "Thanks for ordering. See you again soon." },
  cancelled: { label: "Cancelled", tone: "bg-rose-50 text-rose-700", headline: "Order cancelled", detail: "The cafe cancelled this order. Nothing was charged." },
};

export const STEPS: OrderStatus[] = ["pending", "preparing", "ready", "completed"];
