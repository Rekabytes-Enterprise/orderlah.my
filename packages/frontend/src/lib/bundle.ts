import type { Bundle, BundleChoice, Product } from "./types";

/** choice id -> product id -> how many. The server prices the same picks again. */
export type Picks = Record<number, Record<number, number>>;

/** Products this choice offers, in menu order, with what each costs on top. */
export function choiceOptions(c: BundleChoice, products: Product[]): { product: Product; extra: number }[] {
  if (c.mode === "items") {
    const extras = new Map(c.items.map((i) => [i.productId, i.extra]));
    return products.filter((p) => extras.has(p.id)).map((product) => ({ product, extra: extras.get(product.id)! }));
  }
  return products
    .filter((p) => c.wholeMenu || (p.categoryId !== null && c.categoryIds.includes(p.categoryId)))
    .map((product) => ({ product, extra: c.includedUpTo === null ? 0 : Math.max(0, product.price - c.includedUpTo) }));
}

export const pickedCount = (picks: Picks, c: BundleChoice) => Object.values(picks[c.id] ?? {}).reduce((a, b) => a + b, 0);

/** False when a required choice has nothing left to pick. */
export const canOrder = (b: Bundle, products: Product[]) => b.choices.every((c) => !c.required || choiceOptions(c, products).some((o) => o.product.isAvailable));

/** Price of one bundle with these picks, and the same items at menu price. */
export function pricePicks(b: Bundle, products: Product[], picks: Picks) {
  let price = b.price;
  let menuPrice = 0;
  const lines = [];
  for (const c of b.choices) {
    for (const { product, extra } of choiceOptions(c, products)) {
      const qty = picks[c.id]?.[product.id] ?? 0;
      if (!qty) continue;
      price += extra * qty;
      menuPrice += product.price * qty;
      lines.push({ choiceId: c.id, productId: product.id, name: product.name, qty, extra: extra * qty });
    }
  }
  return { price, saving: menuPrice - price, lines };
}

/** Rebuilds the picks of a basket line, leaving out what can't be picked any more. */
export function picksFrom(b: Bundle, products: Product[], lines: { choiceId: number; productId: number; qty: number }[]): Picks {
  const picks: Picks = {};
  for (const c of b.choices) {
    let left = c.max;
    const open = new Set(choiceOptions(c, products).filter((o) => o.product.isAvailable).map((o) => o.product.id));
    const mine: Record<number, number> = {};
    for (const l of lines) {
      if (l.choiceId !== c.id || !open.has(l.productId) || left <= 0) continue;
      mine[l.productId] = Math.min(left, l.qty);
      left -= mine[l.productId]!;
    }
    picks[c.id] = mine;
  }
  return picks;
}
