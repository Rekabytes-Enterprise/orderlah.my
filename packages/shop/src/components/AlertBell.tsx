"use client";
import { useEffect, useState } from "react";
import { shopApi } from "../lib/api";

type PushInfo = { enabled: boolean; publicKey: string | null };
export type PushState = "unsupported" | "off" | "on" | "blocked" | "busy";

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

/** Shared push state for this device: reads the backend, finishes any
 *  granted-but-unregistered subscription quietly, and prompts once per
 *  device on first load. Returns the manual toggle for the settings UI. */
function usePush(): { state: PushState; toggle: () => void } {
  const [state, setState] = useState<PushState>("off");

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
            try {
              await subscribeWith(info.publicKey);
            } catch {
              /* stay off; the settings switch can retry */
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
            // iOS refuses a gesture-less prompt: the settings switch retries.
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

  return { state, toggle };
}

/** Invisible: keeps the first-load permission prompt and auto-subscribe
 *  alive now that the bell is gone from the header. */
export function PushAuto() {
  usePush();
  return null;
}

/** The switch row for the Settings page. */
export function AlertToggle() {
  const { state, toggle } = usePush();
  if (state === "unsupported") {
    return (
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-bold">New order alerts</p>
          <p className="text-sm text-mute">This browser cannot receive push alerts. The console keeps chiming and refreshing while it is open.</p>
        </div>
      </div>
    );
  }
  const on = state === "on";
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="font-bold">New order alerts</p>
        <p className="text-sm text-mute">Push a notification to this device when an order arrives, even with the console closed.</p>
        {state === "blocked" && (
          <p className="mt-1 text-xs font-semibold text-rose-600">
            Blocked in your browser settings — allow notifications for this site, then switch this back on.
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="New order alerts"
        disabled={state === "busy"}
        onClick={toggle}
        className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${state === "busy" ? "bg-stone-100" : on ? "bg-emerald-500" : "bg-stone-200"}`}
      >
        <span className={`absolute top-1 grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"} ${state === "busy" ? "opacity-60" : ""}`} />
      </button>
    </div>
  );
}
