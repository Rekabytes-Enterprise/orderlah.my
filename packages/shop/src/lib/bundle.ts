import type { Bundle, BundleChoice, Product } from "./types";

/** A choice while it is being edited. Money the seller has not filled in is null, and NaN when it is not a valid amount. */
export type ChoiceDraft = Omit<BundleChoice, "items" | "includedUpTo"> & {
  items: Record<number, number | null>;
  /** Pricier items cost extra above `includedUpTo`. */
  capped: boolean;
  includedUpTo: number | null;
};

export type BundleDraft = {
  id?: number;
  shopId: number;
  name: string;
  description: string;
  price: number | null;
  image: string | null;
  isAvailable: boolean;
  choices: ChoiceDraft[];
};

export type ChoiceOption = { product: Product; extra: number };

// New choices get a negative id here; the server gives them a real one.
let temporary = 0;

export function blankChoice(kind: "choice" | "addons"): ChoiceDraft {
  return {
    id: --temporary,
    name: kind === "addons" ? "Add-ons" : "",
    mode: "items",
    items: {},
    categoryIds: [],
    wholeMenu: false,
    capped: false,
    includedUpTo: null,
    max: kind === "addons" ? 2 : 1,
    required: kind === "choice",
  };
}

export const blankBundle = (shopId: number): BundleDraft => ({ shopId, name: "", description: "", price: null, image: null, isAvailable: true, choices: [blankChoice("choice")] });

export const toDraft = (b: Bundle): BundleDraft => ({
  id: b.id,
  shopId: b.shopId,
  name: b.name,
  description: b.description,
  price: b.price,
  image: b.image,
  isAvailable: b.isAvailable,
  choices: b.choices.map((c) => ({ ...c, items: Object.fromEntries(c.items.map((i) => [i.productId, i.extra])), capped: c.includedUpTo !== null })),
});

export function toInput(d: BundleDraft) {
  return {
    shopId: d.shopId,
    name: d.name.trim(),
    description: d.description,
    price: d.price ?? 0,
    image: d.image,
    isAvailable: d.isAvailable,
    choices: d.choices.map((c) => ({
      id: Math.max(0, c.id),
      name: c.name.trim(),
      mode: c.mode,
      items: c.mode === "items" ? Object.entries(c.items).map(([id, extra]) => ({ productId: Number(id), extra: extra ?? 0 })) : [],
      categoryIds: c.mode === "categories" && !c.wholeMenu ? c.categoryIds : [],
      wholeMenu: c.mode === "categories" && c.wholeMenu,
      includedUpTo: c.mode === "categories" && c.capped ? c.includedUpTo : null,
      max: c.max,
      required: c.required,
    })),
  };
}

const amount = (sen: number | null) => (sen !== null && Number.isFinite(sen) ? sen : 0);

/** What this choice offers, in menu order. */
export function choiceOptions(c: ChoiceDraft, products: Product[]): ChoiceOption[] {
  if (c.mode === "items") return products.filter((p) => p.id in c.items).map((product) => ({ product, extra: amount(c.items[product.id] ?? null) }));
  return products
    .filter((p) => c.wholeMenu || (p.categoryId !== null && c.categoryIds.includes(p.categoryId)))
    .map((product) => ({ product, extra: c.capped ? Math.max(0, product.price - amount(c.includedUpTo)) : 0 }));
}

export const pickRule = (c: { max: number; required: boolean }) => (c.required ? `Pick ${c.max}` : `Pick up to ${c.max}`);

/** Sen from typed ringgit: null when empty, NaN when it is not a price. */
export function toSen(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  return /^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(value) ? Math.round(Number(value) * 100) : NaN;
}

/** First problem per field; choices are keyed by their id. */
export function bundleErrors(d: BundleDraft, products: Product[]): Map<string | number, string> {
  const bad = new Map<string | number, string>();
  const missing = (sen: number | null) => sen === null || !Number.isFinite(sen);
  if (!d.name.trim()) bad.set("name", "Enter a bundle name");
  if (missing(d.price)) bad.set("price", "Enter a price, for example 15.90");
  if (!d.choices.length) bad.set("choices", "Add at least one choice");
  for (const c of d.choices) {
    if (!c.name.trim()) bad.set(c.id, "Give this choice a name");
    else if (c.mode === "items") {
      const unpriced = products.find((p) => p.id in c.items && missing(c.items[p.id] ?? null));
      if (!choiceOptions(c, products).length) bad.set(c.id, "Add at least one item");
      else if (unpriced) bad.set(c.id, `Enter the extra charge for ${unpriced.name}, or set it to Included`);
    } else if (!c.wholeMenu && !c.categoryIds.length) bad.set(c.id, "Choose at least one category");
    else if (!choiceOptions(c, products).length) bad.set(c.id, "There are no items in that category yet");
    else if (c.capped && missing(c.includedUpTo)) bad.set(c.id, "Enter the price that's included, or choose All included");
  }
  return bad;
}
