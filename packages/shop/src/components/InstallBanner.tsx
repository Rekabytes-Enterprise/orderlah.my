"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, X } from "lucide-react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const KEY = "orderlah.install";
const DISMISS_DAYS = 30;

function alreadyInstalled(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      // iOS Safari
      (navigator as unknown as { standalone?: boolean }).standalone === true)
  );
}

function storedState(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function InstallBanner() {
  const pathname = usePathname();
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (storedState() === "installed") return;
    if (alreadyInstalled()) {
      try { localStorage.setItem(KEY, "installed"); } catch {}
      return;
    }
    const dismissed = storedState().match(/^dismissed:(\d+)$/);
    if (dismissed && Date.now() - Number(dismissed[1]) < DISMISS_DAYS * 86_400_000) return;

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as PromptEvent);
      setHidden(false);
    };
    const onInstalled = () => {
      try { localStorage.setItem(KEY, "installed"); } catch {}
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // iOS never fires beforeinstallprompt; show the manual hint instead.
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const safari = /safari/i.test(navigator.userAgent) && !/crios|edg|firefox/i.test(navigator.userAgent);
    if (ios && safari) setIosHint(true);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Hide once the user installs, dismisses, or reaches the live order page.
  useEffect(() => {
    if (pathname === "/orders" || pathname.startsWith("/login") || pathname.startsWith("/register")) setHidden(true);
  }, [pathname]);

  if (hidden) return null;

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") {
      try { localStorage.setItem(KEY, "installed"); } catch {}
      setHidden(true);
    } else {
      try { localStorage.setItem(KEY, `dismissed:${Date.now()}`); } catch {}
      setHidden(true);
    }
  }

  function dismiss() {
    try { localStorage.setItem(KEY, `dismissed:${Date.now()}`); } catch {}
    setHidden(true);
  }

  return (
    <div className="fixed inset-x-0 bottom-20 z-40 px-4 pb-safe lg:bottom-4 lg:px-0">
      <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-float animate-pop">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500"><Download size={20} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Install the seller console</p>
          <p className="truncate text-xs text-white/70">
            {prompt
              ? "Take new orders even on the counter tablet."
              : iosHint
                ? "iPhone: tap Share, then Add to Home Screen."
                : "Add it to your home screen."}
          </p>
        </div>
        {prompt && (
          <button onClick={install} className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-sm font-bold text-ink">
            Install
          </button>
        )}
        <button onClick={dismiss} aria-label="Dismiss" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/60 hover:bg-white/10">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
