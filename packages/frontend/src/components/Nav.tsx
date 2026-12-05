"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Home, Receipt, Search, ShoppingBag, User } from "lucide-react";
import { api } from "../lib/api";
import { useCart } from "../lib/cart";
import { Logo } from "./Logo";

const TABS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/search", label: "Search", icon: Search },
  { href: "/orders", label: "Orders", icon: Receipt },
  { href: "/cart", label: "Basket", icon: ShoppingBag },
  { href: "/profile", label: "Profile", icon: User },
];

function active(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Bottom tabs on phones, a slim top bar on wider screens. */
export function Nav({ signedIn = false }: { signedIn?: boolean }) {
  const pathname = usePathname();
  const { count } = useCart();
  const hidden = pathname.startsWith("/shop/") || pathname === "/checkout" || pathname === "/cart" || /^\/orders\/.+/.test(pathname);
  const [pointsDot, setPointsDot] = useState(false);

  // Dot the Profile tab when the wallet grew since it was last opened —
  // cashback lands on completion, usually while the customer is elsewhere.
  useEffect(() => {
    let stop = false;
    api<{ balance: number }>("/v1/loyalty")
      .then((v) => {
        if (stop) return;
        const key = "orderlah.points.seen";
        if (pathname === "/profile") {
          localStorage.setItem(key, String(v.balance));
          setPointsDot(false);
          return;
        }
        const seen = localStorage.getItem(key);
        if (seen === null) {
          localStorage.setItem(key, String(v.balance));
          return;
        }
        if (v.balance > Number(seen)) setPointsDot(true);
      })
      .catch(() => undefined); // Signed out or backend down: no dot.
    return () => {
      stop = true;
    };
  }, [pathname]);

  return (
    <>
      <header className="sticky top-0 z-30 hidden border-b border-line bg-white/85 backdrop-blur-xl md:block">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
          <Link href="/"><Logo /></Link>
          <nav className="ml-auto flex items-center gap-1">
            {signedIn && (
              <a href="/auth/signout" className="mr-2 text-sm font-semibold text-mute hover:text-ink">Sign out</a>
            )}
            {TABS.filter((t) => t.href !== "/cart").map(({ href, label }) => (
              <Link key={href} href={href} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${active(pathname, href) ? "bg-ink text-white" : "text-mute hover:bg-stone-100 hover:text-ink"}`}>
                {label}
              </Link>
            ))}
          </nav>
          <Link href="/cart" className="ml-auto inline-flex items-center gap-2 rounded-full bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600">
            <ShoppingBag size={16} /> Basket{count > 0 && <span className="rounded-full bg-white/25 px-2 text-xs">{count}</span>}
          </Link>
        </div>
      </header>
      {!hidden && (
        <nav className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 rounded-2xl border border-line bg-white shadow-xl md:hidden">
          <div className="mx-auto grid max-w-md grid-cols-5">
            {TABS.map(({ href, label, icon: Icon }) => {
              const on = active(pathname, href);
              return (
                <Link key={href} href={href} className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition ${on ? "text-brand-600" : "text-stone-400"}`}>
                  <span className="relative">
                    <Icon size={22} strokeWidth={on ? 2.4 : 1.8} />
                    {href === "/cart" && count > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[18px] rounded-full bg-brand-500 px-1 text-center text-[10px] leading-[18px] text-white">{count}</span>
                    )}
                    {href === "/profile" && pointsDot && (
                      <span className="absolute -top-0.5 -right-1.5 h-2.5 w-2.5 rounded-full bg-brand-500 ring-2 ring-white" />
                    )}
                  </span>
                  {label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );
}
