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

async function subscribeWith(publicKey: string): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toKey(publicKey),
  });
  const json = subscription.toJSON();
  await shopApi("/push", "POST", { endpoint: json.endpoint, keys: json.keys });
}

/**
 * First console load asks for notification permission once, and if the
 * seller allows (or allowed before), subscribes this device automatically —
 * no manual step. The bell stays as the status light and as the retry
 * gesture for platforms that refuse a prompt without one (iOS).
 */
export function AlertBell({ className = "", withLabel = false }: { className?: string; withLabel?: boolean }) {
  const [state, setState] = useState<State>("off");

  useEffect(() => {
    let stop = false;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
      setState("unsupported");
      return;
    }
    shopApi<PushInfo>("/push")
      .then(async (info) => {
        if (stop) return;
        if (!info.enabled || !info.publicKey) {
          setState("unsupported");
          return;
        }
        const registration = await navigator.serviceWorker.ready;
        if (stop) return;
        const existing = await registration.pushManager.getSubscription();
        if (stop) return;
        if (Notification.permission === "denied") {
          setState("blocked");
          return;
        }
        if (Notification.permission === "granted") {
          if (!existing) {
            // Already allowed but never registered (e.g. the old manual bell
            // failed): finish the job quietly.
            try {
              await subscribeWith(info.publicKey);
            } catch {
              /* stay off; the bell click can retry */
            }
          }
          if (!stop) setState("on");
          return;
        }
        // Permission never asked: prompt once per device, then subscribe.
        if (!localStorage.getItem("orderlah.push.asked")) {
          localStorage.setItem("orderlah.push.asked", "1");
          try {
            const permission = await Notification.requestPermission();
            if (stop) return;
            if (permission === "granted") {
              await subscribeWith(info.publicKey);
              if (!stop) setState("on");
              return;
            }
            if (!stop) setState(permission === "denied" ? "blocked" : "off");
          } catch {
            // iOS refuses a gesture-less prompt: leave the bell to retry.
            if (!stop) setState("off");
          }
          return;
        }
        if (!stop) setState(existing ? "on" : "off");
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
      await subscribeWith(info.publicKey);
      setState("on");
    } catch {
      setState("off");
    }
  }

  if (state === "unsupported") return null;
  const label =
    state === "on"
      ? "Order alerts are on for this device"
      : state === "blocked"
        ? "Blocked — allow notifications for this site in browser settings, then tap to retry"
        : state === "busy"
          ? "Working…"
          : "Tap to turn on order alerts";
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
