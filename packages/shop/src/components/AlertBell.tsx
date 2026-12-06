"use client";
import { useEffect, useState } from "react";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { shopApi } from "../lib/api";

type PushInfo = { enabled: boolean; publicKey: string | null };
type State = "unsupported" | "off" | "on" | "blocked" | "busy";

function toKey(base64: string): Uint8Array<ArrayBuffer> {
  const normalized = base64.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** One toggle: the seller's device asks the browser for notification
 *  permission, subscribes through the service worker, and registers the
 *  endpoint with the backend, tied to this seller. Off = unsubscribe. */
export function AlertBell({ className = "", withLabel = false }: { className?: string; withLabel?: boolean }) {
  const [state, setState] = useState<State>("off");

  useEffect(() => {
    let stop = false;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setState("unsupported");
      return;
    }
    shopApi<PushInfo>("/push")
      .then(async (info) => {
        if (stop) return;
        if (!info.enabled) {
          setState("unsupported");
          return;
        }
        if (Notification.permission === "denied") {
          setState("blocked");
          return;
        }
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!stop) setState(subscription ? "on" : "off");
      })
      .catch(() => {
        if (!stop) setState("unsupported");
      });
    return () => {
      stop = true;
    };
  }, []);

  async function toggle() {
    if (state === "busy" || state === "unsupported") return;
    setState("busy");
    try {
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await shopApi("/push", "DELETE", { endpoint: existing.endpoint }).catch(() => undefined);
        await existing.unsubscribe();
        setState("off");
        return;
      }
      if (state === "blocked") {
        setState("blocked");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      const info = await shopApi<PushInfo>("/push");
      if (!info.enabled || !info.publicKey) {
        setState("unsupported");
        return;
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toKey(info.publicKey),
      });
      const json = subscription.toJSON();
      await shopApi("/push", "POST", { endpoint: json.endpoint, keys: json.keys });
      setState("on");
    } catch {
      setState("off");
    }
  }

  if (state === "unsupported") return null;
  const label =
    state === "on"
      ? "Order alerts are on"
      : state === "blocked"
        ? "Blocked — allow notifications for this site in browser settings"
        : state === "busy"
          ? "Working…"
          : "Turn on order alerts";
  return (
    <button type="button" onClick={toggle} title={label} aria-label={label} aria-pressed={state === "on"} className={className}>
      {state === "busy" ? (
        <Loader2 size={18} className="animate-spin" />
      ) : state === "on" ? (
        <BellRing size={18} className="text-emerald-600" />
      ) : (
        <BellOff size={18} className={state === "blocked" ? "text-rose-500" : ""} />
      )}
      {withLabel && <span>{state === "on" ? "Order alerts on" : state === "blocked" ? "Alerts blocked" : "Order alerts off"}</span>}
    </button>
  );
}
