"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, LogOut, Package, Receipt, ShieldCheck, Store, Users } from "lucide-react";
import { adminApi } from "../lib/api";

const LINKS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/shops", label: "Shops", icon: Store },
  { href: "/orders", label: "Orders", icon: Receipt },
  { href: "/products", label: "Products", icon: Package },
  { href: "/customers", label: "Customers", icon: Users },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await adminApi("/session", "DELETE").catch(() => undefined);
    window.location.assign("/login");
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 md:px-6">
          <Link href="/" className="flex items-center gap-2 font-extrabold tracking-tight">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white"><ShieldCheck size={16} /></span>
            Orderlah <span className="text-mute">Admin</span>
          </Link>
          <nav className="no-scrollbar -mx-2 flex flex-1 items-center gap-1 overflow-x-auto px-2">
            {LINKS.map(({ href, label, icon: Icon }) => {
              const on = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition ${on ? "bg-ink text-white" : "text-mute hover:bg-stone-100 hover:text-ink"}`}>
                  <Icon size={15} /> {label}
                </Link>
              );
            })}
          </nav>
          <button onClick={signOut} disabled={busy} className="btn-ghost shrink-0 px-3 py-2 text-sm">
            <LogOut size={15} /> <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 md:px-6">{children}</main>
    </div>
  );
}
