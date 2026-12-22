"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { BundlePick } from "./types";

export type CartLine = {
  key: string;
  /** Null for a bundle, which has `bundleId` and `picks` instead. */
  productId: number | null;
  bundleId: number | null;
  picks: BundlePick[];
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
  lines: { productId?: number; bundleId?: number; picks?: BundlePick[]; name: string; price: number; image: string | null; qty: number; note: string }[];
};

type Ctx = {
  cart: Cart;
  ready: boolean;
  count: number;
  subtotal: number;
  authRequired: boolean;
  add: (shop: { id: number; slug: string; name: string }, line: Omit<CartLine, "key">) => void;
  replace: (key: string, line: Omit<CartLine, "key">) => void;
  setQty: (key: string, qty: number) => void;
  clear: () => void;
  qtyOf: (productId: number) => number;
};

const CartContext = createContext<Ctx | null>(null);

/** Lines with the same product, picks and note are one line. */
function keyOf(line: Omit<CartLine, "key">): string {
  const picks = line.picks.map((p) => `${p.choiceId}.${p.productId}x${p.qty}`).sort().join(",");
  const what = line.bundleId === null ? `${line.productId}` : `b${line.bundleId}(${picks})`;
  return `${what}:${line.note.trim().toLowerCase()}`;
}

/** Joins lines that became the same, keeping the first one's place. */
function merge(lines: CartLine[]): CartLine[] {
  const out: CartLine[] = [];
  for (const l of lines) {
    const at = out.findIndex((x) => x.key === l.key);
    if (at < 0) out.push(l);
    else out[at] = { ...out[at]!, qty: Math.min(50, out[at]!.qty + l.qty) };
  }
  return out;
}

function toCart(s: ServerCart): Cart {
  if (s.shopId == null || s.lines.length === 0) return null;
  return {
    shopId: s.shopId,
    shopSlug: s.shopSlug,
    shopName: s.shopName,
    lines: merge(s.lines.map((l) => {
      const line = { ...l, productId: l.productId ?? null, bundleId: l.bundleId ?? null, picks: l.picks ?? [] };
      return { ...line, key: keyOf(line) };
    })),
  };
}

/** One basket line the way the cart and order endpoints take it. */
export function lineInput(l: CartLine) {
  const what = l.bundleId === null ? { productId: l.productId } : { bundleId: l.bundleId, picks: l.picks.map(({ choiceId, productId, qty }) => ({ choiceId, productId, qty })) };
  return { ...what, qty: l.qty, note: l.note };
}

// Sends the whole desired basket; the server validates products and prices.
function toServer(cart: Cart) {
  return {
    shopId: cart?.shopId ?? 0,
    items: (cart?.lines ?? []).map(lineInput),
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
      const next = { ...base, lines: merge([...base.lines, { ...line, key: keyOf(line) }]) };
      // Defer the network write out of the state updater.
      queueMicrotask(() => push(next));
      return next;
    });
  }, [push]);

  const replace: Ctx["replace"] = useCallback((key, line) => {
    setCart((current) => {
      if (!current) return current;
      const next = { ...current, lines: merge(current.lines.map((l) => (l.key === key ? { ...line, key: keyOf(line) } : l))) };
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
      replace,
      setQty,
      clear,
      qtyOf: (id) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.qty, 0),
    };
  }, [cart, ready, authRequired, add, replace, setQty, clear]);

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
