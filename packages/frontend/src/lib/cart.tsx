"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "./api";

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

type ServerCart = {
  shopId: number | null;
  shopSlug: string;
  shopName: string;
  lines: { productId: number; name: string; price: number; image: string | null; qty: number; note: string }[];
};

type Ctx = {
  cart: Cart;
  ready: boolean;
  count: number;
  subtotal: number;
  authRequired: boolean;
  add: (shop: { id: number; slug: string; name: string }, line: Omit<CartLine, "key">) => void;
  setQty: (key: string, qty: number) => void;
  clear: () => void;
  qtyOf: (productId: number) => number;
};

const CartContext = createContext<Ctx | null>(null);

const keyOf = (productId: number, note: string) => `${productId}:${note.trim().toLowerCase()}`;

function toCart(s: ServerCart): Cart {
  if (s.shopId == null || s.lines.length === 0) return null;
  return {
    shopId: s.shopId,
    shopSlug: s.shopSlug,
    shopName: s.shopName,
    lines: s.lines.map((l) => ({ ...l, key: keyOf(l.productId, l.note) })),
  };
}

// Sends the whole desired basket; the server validates products and prices.
function toServer(cart: Cart) {
  return {
    shopId: cart?.shopId ?? 0,
    items: (cart?.lines ?? []).map((l) => ({ productId: l.productId, qty: l.qty, note: l.note })),
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart>(null);
  const [ready, setReady] = useState(false);
  // Set when the server rejects a cart call with 401: the session is missing
  // or expired, so the UI must ask the customer to sign in.
  const [authRequired, setAuthRequired] = useState(false);
  // Guards against a slow PUT overwriting a newer optimistic state.
  const rev = useRef(0);

  const load = useCallback(() => {
    api<ServerCart>("/v1/cart")
      .then((s) => setCart(toCart(s)))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setAuthRequired(true);
        setCart(null);
      });
  }, []);

  useEffect(() => {
    let stop = false;
    api<ServerCart>("/v1/cart")
      .then((s) => !stop && setCart(toCart(s)))
      .catch((e) => {
        if (stop) return;
        if (e instanceof ApiError && e.status === 401) setAuthRequired(true);
        setCart(null);
      })
      .finally(() => !stop && setReady(true));
    return () => { stop = true; };
  }, []);

  const push = useCallback((next: Cart) => {
    setCart(next);
    const my = ++rev.current;
    api<ServerCart>("/v1/cart", { method: "PUT", body: toServer(next) })
      .then((s) => { if (rev.current === my) setCart(toCart(s)); })
      .catch((e) => {
        if (rev.current !== my) return;
        if (e instanceof ApiError && e.status === 401) setAuthRequired(true);
        load();
      });
  }, [load]);

  const add: Ctx["add"] = useCallback((shop, line) => {
    setCart((current) => {
      const base = current && current.shopId === shop.id ? current : { shopId: shop.id, shopSlug: shop.slug, shopName: shop.name, lines: [] };
      const key = keyOf(line.productId, line.note);
      const existing = base.lines.find((l) => l.key === key);
      const lines = existing
        ? base.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + line.qty) } : l))
        : [...base.lines, { ...line, key }];
      const next = { ...base, lines };
      // Defer the network write out of the state updater.
      queueMicrotask(() => push(next));
      return next;
    });
  }, [push]);

  const setQty = useCallback((key: string, qty: number) => {
    setCart((current) => {
      if (!current) return current;
      const lines = current.lines
        .map((l) => (l.key === key ? { ...l, qty: Math.min(50, qty) } : l))
        .filter((l) => l.qty > 0);
      const next = lines.length ? { ...current, lines } : null;
      queueMicrotask(() => push(next));
      return next;
    });
  }, [push]);

  const clear = useCallback(() => {
    rev.current++;
    setCart(null);
    api<ServerCart>("/v1/cart", { method: "DELETE" }).catch(() => undefined);
  }, []);

  const value = useMemo<Ctx>(() => {
    const lines = cart?.lines ?? [];
    return {
      cart,
      ready,
      authRequired,
      count: lines.reduce((n, l) => n + l.qty, 0),
      subtotal: lines.reduce((n, l) => n + l.qty * l.price, 0),
      add,
      setQty,
      clear,
      qtyOf: (id) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.qty, 0),
    };
  }, [cart, ready, authRequired, add, setQty, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}

export type Profile = { name: string; phone: string };
export function loadProfile(): Profile {
  try {
    return { name: "", phone: "", ...JSON.parse(localStorage.getItem("orderlah.profile.v1") ?? "{}") };
  } catch {
    return { name: "", phone: "" };
  }
}
export function saveProfile(profile: Profile) {
  localStorage.setItem("orderlah.profile.v1", JSON.stringify(profile));
}
