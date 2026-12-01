"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type CartLine = {
  key: string;
  productId: number;
  name: string;
  price: number;
  image: string | null;
  qty: number;
  note: string;
};

export type Cart = { shopId: number; shopSlug: string; shopName: string; lines: CartLine[] } | null;

type Ctx = {
  cart: Cart;
  ready: boolean;
  count: number;
  subtotal: number;
  add: (shop: { id: number; slug: string; name: string }, line: Omit<CartLine, "key">) => void;
  setQty: (key: string, qty: number) => void;
  clear: () => void;
  qtyOf: (productId: number) => number;
};

const CartContext = createContext<Ctx | null>(null);
const KEY = "orderlah.cart.v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setCart(JSON.parse(raw));
    } catch {}
    setReady(true);
    const sync = (event: StorageEvent) => {
      if (event.key === KEY) setCart(event.newValue ? JSON.parse(event.newValue) : null);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (cart && cart.lines.length) localStorage.setItem(KEY, JSON.stringify(cart));
    else localStorage.removeItem(KEY);
  }, [cart, ready]);

  const add: Ctx["add"] = useCallback((shop, line) => {
    setCart((current) => {
      const base = current && current.shopId === shop.id ? current : { shopId: shop.id, shopSlug: shop.slug, shopName: shop.name, lines: [] };
      const key = `${line.productId}:${line.note.trim().toLowerCase()}`;
      const existing = base.lines.find((l) => l.key === key);
      const lines = existing
        ? base.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + line.qty) } : l))
        : [...base.lines, { ...line, key }];
      return { ...base, lines };
    });
  }, []);

  const setQty = useCallback((key: string, qty: number) => {
    setCart((current) => {
      if (!current) return current;
      const lines = current.lines
        .map((l) => (l.key === key ? { ...l, qty: Math.min(50, qty) } : l))
        .filter((l) => l.qty > 0);
      return lines.length ? { ...current, lines } : null;
    });
  }, []);

  const value = useMemo<Ctx>(() => {
    const lines = cart?.lines ?? [];
    return {
      cart,
      ready,
      count: lines.reduce((n, l) => n + l.qty, 0),
      subtotal: lines.reduce((n, l) => n + l.qty * l.price, 0),
      add,
      setQty,
      clear: () => setCart(null),
      qtyOf: (id) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.qty, 0),
    };
  }, [cart, ready, add, setQty]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}

const ORDERS = "orderlah.orders.v1";
const PROFILE = "orderlah.profile.v1";
const ORDERS_COOKIE = "orderlah.orders";

export function rememberOrder(id: string) {
  const ids: string[] = JSON.parse(localStorage.getItem(ORDERS) ?? "[]");
  const next = [id, ...ids.filter((x) => x !== id)].slice(0, 50);
  localStorage.setItem(ORDERS, JSON.stringify(next));
  // Mirrored into a cookie so /orders can be server-rendered on first paint.
  try {
    document.cookie = `${ORDERS_COOKIE}=${next.map(encodeURIComponent).join(",")}; path=/; max-age=${90 * 24 * 3600}; SameSite=Lax`;
  } catch {}
}
export function rememberedOrders(): string[] {
  try {
    return JSON.parse(localStorage.getItem(ORDERS) ?? "[]");
  } catch {
    return [];
  }
}
export type Profile = { name: string; phone: string };
export function loadProfile(): Profile {
  try {
    return { name: "", phone: "", ...JSON.parse(localStorage.getItem(PROFILE) ?? "{}") };
  } catch {
    return { name: "", phone: "" };
  }
}
export function saveProfile(profile: Profile) {
  localStorage.setItem(PROFILE, JSON.stringify(profile));
}
