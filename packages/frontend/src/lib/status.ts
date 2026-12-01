import type { Order, OrderStatus } from "./types";

export const STATUS: Record<OrderStatus, { label: string; tone: string; headline: string; detail: string }> = {
  pending: { label: "Sent", tone: "bg-amber-50 text-amber-700", headline: "Order sent", detail: "Waiting for the cafe to accept it." },
  preparing: { label: "Preparing", tone: "bg-sky-50 text-sky-700", headline: "Being prepared", detail: "The barista is on it." },
  ready: { label: "Ready", tone: "bg-emerald-50 text-emerald-700", headline: "Ready to collect", detail: "Head to the counter and show your order code." },
  completed: { label: "Completed", tone: "bg-stone-100 text-stone-600", headline: "Enjoy!", detail: "Thanks for ordering. See you again soon." },
  cancelled: { label: "Cancelled", tone: "bg-rose-50 text-rose-700", headline: "Order cancelled", detail: "The cafe cancelled this order. Nothing was charged." },
};

// Delivery orders read the same statuses with courier wording.
const DELIVERY: Record<OrderStatus, { label: string; tone: string; headline: string; detail: string }> = {
  pending: { label: "Order sent", tone: STATUS.pending.tone, headline: "Order sent", detail: "Waiting for the cafe to accept it." },
  preparing: { label: "Preparing", tone: STATUS.preparing.tone, headline: "Being prepared", detail: "The cafe is getting your order ready." },
  ready: { label: "Out for delivery", tone: "bg-emerald-50 text-emerald-700", headline: "Out for delivery", detail: "Your order is on its way to the address you gave." },
  completed: { label: "Delivered", tone: STATUS.completed.tone, headline: "Delivered", detail: "Enjoy! Thanks for ordering." },
  cancelled: { label: "Cancelled", tone: STATUS.cancelled.tone, headline: "Order cancelled", detail: "The cafe cancelled this order. Anything paid is refunded at the counter." },
};

export function statusInfo(order: Pick<Order, "status" | "type">) {
  return order.type === "delivery" ? DELIVERY[order.status] : STATUS[order.status];
}

export const STEPS: OrderStatus[] = ["pending", "preparing", "ready", "completed"];
