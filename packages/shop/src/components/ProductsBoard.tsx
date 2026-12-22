"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleHelp, Pencil, Plus, Search, Star, Trash2 } from "lucide-react";
import { shopApi } from "../lib/api";
import { blankBundle, toDraft, type BundleDraft } from "../lib/bundle";
import { rm } from "../lib/format";
import type { Bundle, Category, Product, Shop } from "../lib/types";
import { BundleForm } from "./BundleForm";
import { BundleList } from "./BundleList";
import { bundlesGuide } from "./guides/bundles";
import { GuideDialog } from "./guides/GuideDialog";
import { Img } from "./Img";
import { ImageField } from "./ImageField";
import { Confirm, Drawer, Empty, ErrorNote, PageTitle, Toggle } from "./ui";

type Draft = {
  id?: number;
  shopId: number;
  categoryId: number | null;
  name: string;
  description: string;
  price: string;
  image: string | null;
  isAvailable: boolean;
  isFeatured: boolean;
};

const blank = (shopId: number): Draft => ({ shopId, categoryId: null, name: "", description: "", price: "", image: null, isAvailable: true, isFeatured: false });

/** Shops, products and the first filter all arrive server-rendered. */
export function ProductsBoard({ initialShops, initialShopId, initialProducts, initialBundles, startBundle }: { initialShops: Shop[]; initialShopId: number; initialProducts: Product[]; initialBundles: Bundle[]; startBundle: boolean }) {
  const [shops] = useState(initialShops);
  const [shopId, setShopId] = useState(initialShopId);
  const [q, setQ] = useState("");
  const [products, setProducts] = useState(initialProducts);
  const [bundles, setBundles] = useState(initialBundles);
  const [tab, setTab] = useState<"items" | "bundles">(startBundle ? "bundles" : "items");
  const [guide, setGuide] = useState(false);
  const closeGuide = useCallback(() => setGuide(false), []);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [bundleDraft, setBundleDraft] = useState<BundleDraft | null>(() => {
    const shop = initialShops.find((s) => s.productCount) ?? initialShops[0];
    return startBundle && shop ? blankBundle(shop.id) : null;
  });
  const [deleting, setDeleting] = useState<Product | null>(null);

  // Without this a reload would open the form again.
  useEffect(() => {
    if (startBundle) window.history.replaceState(null, "", "/products");
  }, [startBundle]);

  const load = (id = shopId) =>
    shopApi<Product[]>(`/products?shopId=${id}`).then(setProducts).catch((e) => setError(e.message));
  const loadBundles = (id = shopId) =>
    shopApi<Bundle[]>(`/bundles?shopId=${id}`).then(setBundles).catch((e) => setError(e.message));

  const selectShop = (id: number) => {
    setShopId(id);
    setError("");
    load(id);
    loadBundles(id);
  };

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products.filter((p) => !term || p.name.toLowerCase().includes(term) || (p.categoryName ?? "").toLowerCase().includes(term));
  }, [products, q]);
  const visibleBundles = useMemo(() => {
    const term = q.trim().toLowerCase();
    return bundles.filter((b) => !term || b.name.toLowerCase().includes(term) || b.choices.some((c) => c.name.toLowerCase().includes(term)));
  }, [bundles, q]);
  const addBundle = () => setBundleDraft(blankBundle(shopId || shops[0]!.id));

  async function toggle(p: Product, patch: Partial<Pick<Product, "isAvailable" | "isFeatured">>) {
    setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    try {
      await shopApi(`/products/${p.id}`, "PATCH", patch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
      load();
    }
  }

  async function remove(p: Product) {
    try {
      await shopApi(`/products/${p.id}`, "DELETE");
      setProducts((list) => list.filter((x) => x.id !== p.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    }
    setDeleting(null);
  }

  const edit = (p: Product) =>
    setDraft({ id: p.id, shopId: p.shopId, categoryId: p.categoryId, name: p.name, description: p.description, price: (p.price / 100).toFixed(2), image: p.image, isAvailable: p.isAvailable, isFeatured: p.isFeatured });

  if (shops.length === 0) {
    return (
      <>
        <PageTitle title="Products" />
        <Empty title="Create a shop first" body="Products belong to a shop. Add your cafe, then come back to build its menu." action={<Link href="/shops" className="btn-primary">Add a shop</Link>} />
      </>
    );
  }

  return (
    <>
      <PageTitle
        title="Products"
        subtitle={`${products.length} item${products.length === 1 ? "" : "s"} and ${bundles.length} bundle${bundles.length === 1 ? "" : "s"} on the menu`}
        action={tab === "bundles"
          ? <button onClick={addBundle} className="btn-primary"><Plus size={16} /> Add bundle</button>
          : <button onClick={() => setDraft(blank(shopId || shops[0]!.id))} className="btn-primary"><Plus size={16} /> Add product</button>}
      />
      <div className="mb-5 flex gap-2">
        {([["items", "Items"], ["bundles", "Bundles"]] as const).map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setError(""); }} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${tab === id ? "bg-ink text-white" : "bg-white text-stone-600 shadow-card hover:text-ink"}`}>{label}</button>
        ))}
        {tab === "bundles" && <button onClick={() => setGuide(true)} className="ml-auto inline-flex items-center gap-1.5 text-sm font-bold text-brand-600"><CircleHelp size={16} /> How it works</button>}
      </div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === "bundles" ? "Search bundles" : "Search by name or category"} className="input pl-10" />
        </div>
        <select value={shopId} onChange={(e) => selectShop(Number(e.target.value))} className="input sm:w-56">
          <option value={0}>All shops</option>
          {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <ErrorNote message={error} />
      {tab === "bundles" ? (
        <BundleList bundles={visibleBundles} searching={!!q.trim()} showShop={shops.length > 1} onChange={setBundles} onError={setError} onReload={() => loadBundles()} onAdd={addBundle} onEdit={(b) => setBundleDraft(toDraft(b))} />
      ) : visible.length === 0 ? (
        <Empty title="No products found" body={q ? "Try a different search." : "Add your first item with a photo, price and description."} />
      ) : (
        <div className="card divide-y divide-line overflow-hidden">
          <div className="hidden grid-cols-[1fr_120px_110px_90px_90px_88px] gap-4 bg-stone-50 px-5 py-3 text-xs font-bold tracking-wide text-mute uppercase md:grid">
            <span>Item</span><span>Category</span><span className="text-right">Price</span><span className="text-center">Featured</span><span className="text-center">On sale</span><span />
          </div>
          {visible.map((p) => (
            <div key={p.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5 md:grid-cols-[1fr_120px_110px_90px_90px_88px]">
              <div className="flex min-w-0 items-center gap-3.5">
                <Img src={p.image} alt="" className={`h-14 w-14 shrink-0 rounded-xl ${p.isAvailable ? "" : "grayscale opacity-60"}`} iconSize={18} />
                <div className="min-w-0">
                  <p className="truncate font-bold">{p.name}</p>
                  <p className="truncate text-xs text-mute">{p.shopName}{p.description ? ` · ${p.description}` : ""}</p>
                </div>
              </div>
              <span className="hidden truncate text-sm text-stone-600 md:block">{p.categoryName ?? "-"}</span>
              <span className="text-right font-bold md:order-none">{rm(p.price)}</span>
              <div className="flex items-center gap-3 md:contents">
                <button onClick={() => toggle(p, { isFeatured: !p.isFeatured })} aria-label={p.isFeatured ? "Unfeature" : "Feature"} className="mx-auto grid h-9 w-9 place-items-center rounded-lg hover:bg-stone-100">
                  <Star size={18} className={p.isFeatured ? "fill-amber-400 text-amber-400" : "text-stone-300"} />
                </button>
                <div className="flex justify-center"><Toggle checked={p.isAvailable} onChange={(v) => toggle(p, { isAvailable: v })} label="Available" /></div>
              </div>
              <div className="flex justify-end gap-1">
                <button onClick={() => edit(p)} aria-label="Edit" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-stone-100"><Pencil size={16} /></button>
                <button onClick={() => setDeleting(p)} aria-label="Delete" className="grid h-9 w-9 place-items-center rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {draft && (
        <ProductForm
          draft={draft}
          shops={shops}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            load();
          }}
        />
      )}
      {guide && <GuideDialog guide={bundlesGuide} onClose={closeGuide} onAction={() => { setGuide(false); addBundle(); }} />}
      {bundleDraft && (
        <BundleForm
          draft={bundleDraft}
          shops={shops}
          onClose={() => setBundleDraft(null)}
          onSaved={() => {
            setBundleDraft(null);
            loadBundles();
          }}
        />
      )}
      {deleting && (
        <Confirm title={`Delete ${deleting.name}?`} body="It disappears from the menu right away. Past orders keep their copy." confirm="Delete" onCancel={() => setDeleting(null)} onConfirm={() => remove(deleting)} />
      )}
    </>
  );
}

function ProductForm({ draft: initial, shops, onClose, onSaved }: { draft: Draft; shops: Shop[]; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial);
  const [categories, setCategories] = useState<Category[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // The drawer can switch shops, so categories follow the current choice.
  useEffect(() => {
    if (!d.shopId) return;
    shopApi<Category[]>(`/shops/${d.shopId}/categories`).then(setCategories).catch(() => setCategories([]));
  }, [d.shopId]);

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    try {
      const c = await shopApi<Category>(`/shops/${d.shopId}/categories`, "POST", { name });
      setCategories((list) => [...list, c]);
      set("categoryId", c.id);
      setNewCategory("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add category.");
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const price = Math.round(Number(d.price) * 100);
    if (!Number.isFinite(price) || price < 0) return setError("Enter a valid price, for example 12.50");
    setBusy(true);
    setError("");
    const body = { shopId: d.shopId, categoryId: d.categoryId, name: d.name, description: d.description, price, image: d.image, isAvailable: d.isAvailable, isFeatured: d.isFeatured };
    try {
      await (d.id ? shopApi(`/products/${d.id}`, "PUT", body) : shopApi("/products", "POST", body));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <Drawer
      title={d.id ? "Edit product" : "New product"}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-ghost flex-1">Cancel</button>
          <button form="product-form" disabled={busy} className="btn-primary flex-1">{busy ? "Saving…" : d.id ? "Save changes" : "Add to menu"}</button>
        </div>
      }
    >
      <form id="product-form" onSubmit={save} className="space-y-5">
        <ImageField label="Photo" value={d.image} onChange={(v) => set("image", v)} />
        <div>
          <label className="label" htmlFor="p-name">Name</label>
          <input id="p-name" className="input" value={d.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required placeholder="e.g. Iced Spanish Latte" />
        </div>
        <div>
          <label className="label" htmlFor="p-desc">Description</label>
          <textarea id="p-desc" className="input resize-none" rows={3} value={d.description} onChange={(e) => set("description", e.target.value)} maxLength={500} placeholder="What makes it good? Size, ingredients, allergens." />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="p-price">Price (RM)</label>
            <input id="p-price" className="input" value={d.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" required placeholder="12.50" />
          </div>
          <div>
            <label className="label" htmlFor="p-shop">Shop</label>
            <select id="p-shop" className="input" value={d.shopId} onChange={(e) => setD((x) => ({ ...x, shopId: Number(e.target.value), categoryId: null }))} required>
              <option value={0} disabled>Choose…</option>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="p-cat">Category</label>
          <select id="p-cat" className="input" value={d.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value ? Number(e.target.value) : null)}>
            <option value="">No category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="mt-2 flex gap-2">
            <input className="input" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} maxLength={50} placeholder="Or add a new category" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategory(); } }} />
            <button type="button" onClick={addCategory} disabled={!newCategory.trim() || !d.shopId} className="btn-ghost shrink-0">Add</button>
          </div>
        </div>
        <div className="space-y-3 rounded-2xl bg-stone-50 p-4">
          <label className="flex items-center justify-between gap-4">
            <span><span className="block text-sm font-semibold">Available</span><span className="text-xs text-mute">Turn off when sold out</span></span>
            <Toggle checked={d.isAvailable} onChange={(v) => set("isAvailable", v)} label="Available" />
          </label>
          <label className="flex items-center justify-between gap-4">
            <span><span className="block text-sm font-semibold">Featured</span><span className="text-xs text-mute">Shown in Popular on the home page and shop</span></span>
            <Toggle checked={d.isFeatured} onChange={(v) => set("isFeatured", v)} label="Featured" />
          </label>
        </div>
        <ErrorNote message={error} />
      </form>
    </Drawer>
  );
}
