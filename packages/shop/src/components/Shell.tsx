"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { ExternalLink, LayoutDashboard, LogOut, Package, Receipt, Store } from "lucide-react";
import { shopApi } from "../lib/api";
import type { Order } from "../lib/types";
import { Logo } from "./Logo";
import { AlertBell } from "./AlertBell";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/orders", label: "Orders", icon: Receipt },
  { href: "/products", label: "Products", icon: Package },
  { href: "/shops", label: "Shops", icon: Store },
];

// Always provided by the console layout from SHOP_URL.
const ShopUrl = createContext("");
export const useShopUrl = () => useContext(ShopUrl);

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

export function Shell({ children, shopUrl, initialPending }: { children: React.ReactNode; shopUrl: string; initialPending: number }) {
  const pathname = usePathname();
  const [pending, setPending] = useState(initialPending);

  // The count starts from the server render; this only refreshes it.
  useEffect(() => {
    let stop = false;
    const timer = setInterval(() => {
      shopApi<Order[]>("/orders?status=pending")
        .then((list) => !stop && setPending(list.length))
        .catch(() => undefined);
    }, 15000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  async function signOut() {
    await shopApi("/session", "DELETE").catch(() => undefined);
    window.location.assign("/login");
  }

  const badge = (href: string) =>
    href === "/orders" && pending > 0 ? (
      <span className="ml-auto rounded-full bg-brand-500 px-2 py-0.5 text-[11px] font-bold text-white">{pending}</span>
    ) : null;

  return (
    <ShopUrl.Provider value={shopUrl}>
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-white px-4 py-6 lg:flex">
        <div className="px-2"><Logo suffix="shop" /></div>
        <nav className="mt-8 space-y-1">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive(pathname, href) ? "bg-ink text-white" : "text-stone-600 hover:bg-stone-100 hover:text-ink"}`}
            >
              <Icon size={18} /> {label} {badge(href)}
            </Link>
          ))}
        </nav>
        <div className="mt-auto space-y-1 border-t border-line pt-4">
          <AlertBell className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100" withLabel />
          <a href={shopUrl} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100">
            <ExternalLink size={18} /> View shop
          </a>
          <button onClick={signOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-rose-50 hover:text-rose-700">
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-white px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] lg:hidden">
        <Logo suffix="shop" />
        <div className="flex items-center gap-1">
          <AlertBell className="grid h-9 w-9 place-items-center rounded-full hover:bg-stone-100" />
          <button onClick={signOut} aria-label="Sign out" className="grid h-9 w-9 place-items-center rounded-full hover:bg-stone-100"><LogOut size={18} /></button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-28 lg:px-10 lg:pt-10 lg:pb-12">{children}</main>

      <nav className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-4 rounded-2xl border border-line bg-white px-2 shadow-xl lg:hidden">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${isActive(pathname, href) ? "text-brand-600" : "text-stone-400"}`}>
            <Icon size={21} />
            {label}
            {href === "/orders" && pending > 0 && <span className="absolute top-1.5 left-1/2 ml-2 rounded-full bg-brand-500 px-1.5 text-[10px] leading-4 text-white">{pending}</span>}
          </Link>
        ))}
      </nav>
    </div>
    </ShopUrl.Provider>
  );
}
