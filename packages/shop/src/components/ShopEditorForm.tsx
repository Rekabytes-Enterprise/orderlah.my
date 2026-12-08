"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Check, ChevronLeft, ExternalLink, Pencil, Plus, Trash2, X } from "lucide-react";
import { shopApi } from "../lib/api";
import { shopBody, type ShopDraft } from "../lib/shop";
import type { Category, Shop, Voucher } from "../lib/types";
import { ImageField } from "./ImageField";
import { VouchersPanel } from "./VouchersBoard";
import { Confirm, ErrorNote, Toggle } from "./ui";
import { useShopUrl } from "./Shell";

const EMPTY: ShopDraft = { name: "", slug: "", tagline: "", description: "", logo: null, cover: null, address: "", district: "", wazeUrl: null, phone: "", hours: "", prepTimeMin: 15, isOpen: true, paymentQr: null, acceptsDelivery: true, acceptsPickup: true, acceptsDineIn: true };

const draftFrom = (s: Shop): ShopDraft => ({
  name: s.name, slug: s.slug, tagline: s.tagline, description: s.description,
  logo: s.logo, cover: s.cover, address: s.address, district: s.district, wazeUrl: s.wazeUrl, phone: s.phone, hours: s.hours,
  prepTimeMin: s.prepTimeMin, isOpen: s.isOpen, paymentQr: s.paymentQr,
  acceptsDelivery: s.acceptsDelivery, acceptsPickup: s.acceptsPickup, acceptsDineIn: s.acceptsDineIn,
});

/** Shop and its menu sections arrive server-rendered; all edits stay here. */
export function ShopEditorForm({ id, isNew = false, initialShop, initialCategories, initialVouchers = [] }: { id?: number; isNew?: boolean; initialShop: Shop | null; initialCategories: Category[]; initialVouchers?: Voucher[] }) {
  const router = useRouter();
  const shopUrl = useShopUrl();
  const [shop, setShop] = useState<ShopDraft | null>(isNew ? EMPTY : draftFrom(initialShop!));
  const [prep, setPrep] = useState(String(isNew ? 15 : initialShop!.prepTimeMin));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const set = <K extends keyof ShopDraft>(k: K, v: ShopDraft[K]) => {
    setSaved(false);
    setShop((s) => (s ? { ...s, [k]: v } : s));
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!shop) return;
    const prepTimeMin = Number(prep);
    if (!Number.isInteger(prepTimeMin) || prepTimeMin < 1 || prepTimeMin > 180) return setError("Prep time must be a whole number from 1 to 180.");
    setBusy(true);
    setError("");
    try {
      const result = await shopApi<Shop>(isNew ? "/shops" : `/shops/${id}`, isNew ? "POST" : "PUT", shopBody({ ...shop, prepTimeMin }));
      if (isNew) router.replace(`/shops/${result.id}`);
      else {
        setShop(draftFrom(result));
        setSaved(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    try {
      await shopApi(`/shops/${id}`, "DELETE");
      router.replace("/shops");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
      setDeleting(false);
    }
  }

  if (!shop) return <div className="h-96 animate-pulse rounded-2xl bg-white" />;

  return (
    <>
      <Link href="/shops" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-mute hover:text-ink"><ChevronLeft size={16} /> Shops</Link>
      <form onSubmit={save}>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">{isNew ? "New shop" : shop.name || "Untitled shop"}</h1>
          <div className="flex items-center gap-2">
            {saved && <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-600"><Check size={16} /> Saved</span>}
            {!isNew && shop.slug && (
              <a href={`${shopUrl}/shop/${shop.slug}`} target="_blank" rel="noreferrer" className="btn-ghost"><ExternalLink size={15} /> View</a>
            )}
            <button disabled={busy} className="btn-primary">{busy ? "Saving…" : isNew ? "Create shop" : "Save changes"}</button>
          </div>
        </div>
        <ErrorNote message={error} />
        <div className="mt-4 grid gap-6 lg:grid-cols-3">
          <section className="card space-y-5 p-6 lg:col-span-2">
            <h2 className="font-extrabold">Profile</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="s-name">Shop name</label>
                <input id="s-name" className="input" value={shop.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="e.g. Ember & Oak Roasters" />
              </div>
              <div>
                <label className="label" htmlFor="s-slug">Web address</label>
                <div className="flex items-center rounded-xl border border-line bg-stone-50 pl-3 text-sm text-mute focus-within:border-brand-500">
                  /shop/
                  <input id="s-slug" className="w-full bg-transparent px-1 py-2.5 text-ink outline-none" value={shop.slug} onChange={(e) => set("slug", e.target.value)} maxLength={60} placeholder="made from the name" />
                </div>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="s-tag">Tagline</label>
              <input id="s-tag" className="input" value={shop.tagline} onChange={(e) => set("tagline", e.target.value)} maxLength={120} placeholder="One line customers see under your name" />
            </div>
            <div>
              <label className="label" htmlFor="s-desc">About</label>
              <textarea id="s-desc" className="input resize-none" rows={4} value={shop.description} onChange={(e) => set("description", e.target.value)} maxLength={1000} placeholder="Your story, what you serve, anything special." />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="s-addr">Address</label>
                <input id="s-addr" className="input" value={shop.address} onChange={(e) => set("address", e.target.value)} maxLength={200} />
              </div>
              <div>
                <label className="label" htmlFor="s-district">Area / district</label>
                <input id="s-district" className="input" value={shop.district} onChange={(e) => set("district", e.target.value)} maxLength={60} placeholder="e.g. Bangsar, KLCC" />
                <p className="mt-1 text-xs text-mute">Shown on your card and lets customers browse by area.</p>
              </div>
              <div>
                <label className="label" htmlFor="s-phone">Phone</label>
                <input id="s-phone" className="input" value={shop.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} type="tel" />
              </div>
              <div>
                <label className="label" htmlFor="s-hours">Opening hours</label>
                <input id="s-hours" className="input" value={shop.hours} onChange={(e) => set("hours", e.target.value)} maxLength={120} placeholder="Daily 8:00 AM - 10:00 PM" />
              </div>
              <div>
                <label className="label" htmlFor="s-prep">Usual prep time (minutes)</label>
                <input id="s-prep" className="input" value={prep} onChange={(e) => { setSaved(false); setPrep(e.target.value.replace(/\D/g, "")); }} inputMode="numeric" required />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="s-waze">Waze link (optional)</label>
              <input id="s-waze" className="input" value={shop.wazeUrl ?? ""} onChange={(e) => set("wazeUrl", e.target.value || null)} maxLength={300} placeholder="Paste a Waze link, or just your street address" />
              <p className="mt-1 text-xs text-mute">Customers get an “Open in Waze” button. Leave blank to fall back to Google Maps.</p>
            </div>
            <label className="flex items-center justify-between gap-4 rounded-2xl bg-stone-50 p-4">
              <span><span className="block text-sm font-semibold">Taking orders</span><span className="text-xs text-mute">Customers can browse a closed shop but cannot check out</span></span>
              <Toggle checked={shop.isOpen} onChange={(v) => set("isOpen", v)} label="Taking orders" />
            </label>
            <div className="rounded-2xl bg-stone-50 p-4">
              <p className="text-sm font-semibold">Order options</p>
              <p className="text-xs text-mute">Ways customers may order. At least one must stay on.</p>
              <div className="mt-3 space-y-2">
                {([["acceptsDelivery", "Delivery", "Rider brings the order to the customer's address"], ["acceptsPickup", "Self pickup", "Customer pays by QR and collects at the counter"], ["acceptsDineIn", "Dine-in", "Customer gives a table number and the cafe serves there"]] as const).map(([key, label, hint]) => (
                  <label key={key} className="flex items-center justify-between gap-4 rounded-xl bg-white px-3.5 py-2.5 shadow-card">
                    <span><span className="block text-sm font-semibold">{label}</span><span className="text-xs text-mute">{hint}</span></span>
                    <Toggle checked={shop[key]} onChange={(v) => set(key, v)} label={label} />
                  </label>
                ))}
              </div>
            </div>
          </section>
          <section className="space-y-6">
            <div className="card space-y-5 p-6">
              <h2 className="font-extrabold">Images</h2>
              <ImageField label="Cover photo" value={shop.cover} onChange={(v) => set("cover", v)} aspect="aspect-[16/9]" hint="A wide photo of your space or signature drink." />
              <div className="w-40"><ImageField label="Logo" value={shop.logo} onChange={(v) => set("logo", v)} aspect="aspect-square" hint="Square, 512 px+" /></div>
            </div>
            <div className="card space-y-4 p-6">
              <h2 className="font-extrabold">Payment QR</h2>
              <p className="text-sm text-mute">Your DuitNow or FPX QR. Customers scan it at checkout and attach the receipt.</p>
              <div className="w-40"><ImageField label="QR image" value={shop.paymentQr} onChange={(v) => set("paymentQr", v)} aspect="aspect-square" hint="Square screenshot of your QR" /></div>
            </div>
          </section>
        </div>
      </form>

      {!isNew && <Categories shopId={id!} initialList={initialCategories} />}

      {!isNew && <VouchersPanel shopId={id!} initialList={initialVouchers} />}

      {!isNew && (
        <section className="card mt-6 flex flex-wrap items-center justify-between gap-4 border-rose-200 p-6">
          <div>
            <h2 className="font-extrabold text-rose-700">Delete shop</h2>
            <p className="text-sm text-mute">Removes the shop, its menu and its order history.</p>
          </div>
          <button type="button" onClick={() => setDeleting(true)} className="btn border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"><Trash2 size={15} /> Delete shop</button>
        </section>
      )}
      {deleting && <Confirm title={`Delete ${shop.name}?`} body="This removes the shop, all its products and all its orders. This cannot be undone." confirm="Delete shop" onCancel={() => setDeleting(false)} onConfirm={remove} />}
    </>
  );
}

function Categories({ shopId, initialList }: { shopId: number; initialList: Category[] }) {
  const [list, setList] = useState(initialList);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    }
  }

  const add = () =>
    run(async () => {
      const c = await shopApi<Category>(`/shops/${shopId}/categories`, "POST", { name });
      setList((l) => [...l, c]);
      setName("");
    });

  const rename = () =>
    run(async () => {
      if (!editing) return;
      const c = await shopApi<Category>(`/categories/${editing.id}`, "PUT", { name: editing.name });
      setList((l) => l.map((x) => (x.id === c.id ? c : x)));
      setEditing(null);
    });

  const move = (index: number, delta: number) =>
    run(async () => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item!);
      setList(next.map((c, i) => ({ ...c, sort: i })));
      await Promise.all(next.map((c, i) => shopApi(`/categories/${c.id}`, "PUT", { name: c.name, sort: i })));
    });

  const remove = (c: Category) =>
    run(async () => {
      await shopApi(`/categories/${c.id}`, "DELETE");
      setList((l) => l.filter((x) => x.id !== c.id));
    });

  return (
    <section className="card mt-6 p-6">
      <h2 className="font-extrabold">Menu sections</h2>
      <p className="text-sm text-mute">These become the tabs on your shop page. Products in a removed section move to “More”.</p>
      <div className="mt-4 divide-y divide-line rounded-2xl border border-line">
        {list.length === 0 && <p className="px-4 py-5 text-sm text-mute">No sections yet.</p>}
        {list.map((c, i) => (
          <div key={c.id} className="flex items-center gap-2 px-4 py-2.5">
            {editing?.id === c.id ? (
              <>
                <input autoFocus className="input py-1.5" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={50} onKeyDown={(e) => e.key === "Enter" && rename()} />
                <button onClick={rename} aria-label="Save" className="grid h-8 w-8 place-items-center rounded-lg text-emerald-600 hover:bg-emerald-50"><Check size={16} /></button>
                <button onClick={() => setEditing(null)} aria-label="Cancel" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-stone-100"><X size={16} /></button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm font-semibold">{c.name}</span>
                <button disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-stone-100 disabled:opacity-30"><ArrowUp size={15} /></button>
                <button disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-stone-100 disabled:opacity-30"><ArrowDown size={15} /></button>
                <button onClick={() => setEditing({ id: c.id, name: c.name })} aria-label="Rename" className="grid h-8 w-8 place-items-center rounded-lg hover:bg-stone-100"><Pencil size={15} /></button>
                <button onClick={() => remove(c)} aria-label="Delete" className="grid h-8 w-8 place-items-center rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 size={15} /></button>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="New section, e.g. Non-coffee" onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) add(); }} />
        <button type="button" onClick={add} disabled={!name.trim()} className="btn-dark shrink-0"><Plus size={15} /> Add</button>
      </div>
      <div className="mt-3"><ErrorNote message={error} /></div>
    </section>
  );
}
