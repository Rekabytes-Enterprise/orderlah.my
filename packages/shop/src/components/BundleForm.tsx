"use client";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import { shopApi } from "../lib/api";
import { blankChoice, bundleErrors, choiceOptions, pickRule, toInput, toSen, type BundleDraft, type ChoiceDraft } from "../lib/bundle";
import { rm } from "../lib/format";
import type { Category, Product, Shop } from "../lib/types";
import { Img } from "./Img";
import { ImageField } from "./ImageField";
import { Drawer, ErrorNote, Toggle } from "./ui";

type Menu = { products: Product[]; categories: Category[] };

export function BundleForm({ draft: initial, shops, onClose, onSaved }: { draft: BundleDraft; shops: Shop[]; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [openId, setOpenId] = useState<number | null>(initial.choices[0]?.id ?? null);
  const [errors, setErrors] = useState<Map<string | number, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (patch: Partial<BundleDraft>) => { setD((x) => ({ ...x, ...patch })); setErrors(new Map()); setError(""); };
  const setChoice = (id: number, patch: Partial<ChoiceDraft>) => {
    setD((x) => ({ ...x, choices: x.choices.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
    setErrors(new Map());
    setError("");
  };

  // The menu follows the chosen shop. Anything deleted from it since the
  // bundle was saved is dropped here, or the server would refuse the save.
  useEffect(() => {
    let stop = false;
    setMenu(null);
    Promise.all([shopApi<Product[]>(`/products?shopId=${d.shopId}`), shopApi<Category[]>(`/shops/${d.shopId}/categories`)])
      .then(([products, categories]) => {
        if (stop) return;
        const onMenu = new Set(products.map((p) => p.id));
        const known = new Set(categories.map((c) => c.id));
        setD((x) => ({
          ...x,
          choices: x.choices.map((c) => ({
            ...c,
            items: Object.fromEntries(Object.entries(c.items).filter(([id]) => onMenu.has(Number(id)))),
            categoryIds: c.categoryIds.filter((id) => known.has(id)),
          })),
        }));
        setMenu({ products, categories });
      })
      .catch((e) => !stop && setError(e instanceof Error ? e.message : "Could not load the menu."));
    return () => { stop = true; };
  }, [d.shopId]);

  function addChoice(kind: "choice" | "addons") {
    const c = blankChoice(kind);
    set({ choices: [...d.choices, c] });
    setOpenId(c.id);
  }

  function move(index: number, by: number) {
    const choices = [...d.choices];
    const [moved] = choices.splice(index, 1);
    choices.splice(index + by, 0, moved!);
    set({ choices });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!menu) return;
    const bad = bundleErrors(d, menu.products);
    setErrors(bad);
    const first = d.choices.find((c) => bad.has(c.id));
    if (first) setOpenId(first.id);
    if (bad.size) return;
    setBusy(true);
    setError("");
    try {
      await (d.id ? shopApi(`/bundles/${d.id}`, "PUT", toInput(d)) : shopApi("/bundles", "POST", toInput(d)));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  const problem = errors.size ? `Not saved yet. ${[...errors.values()][0]}.` : error;

  return (
    <Drawer
      title={d.id ? "Edit bundle" : "New bundle"}
      onClose={onClose}
      footer={
        <>
          {problem && <div className="mb-3"><ErrorNote message={problem} /></div>}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost flex-1">Cancel</button>
            <button form="bundle-form" disabled={busy || !menu} className="btn-primary flex-1">{busy ? "Saving…" : d.id ? "Save changes" : "Add to menu"}</button>
          </div>
        </>
      }
    >
      <form id="bundle-form" onSubmit={save} noValidate className="space-y-5">
        <ImageField label="Photo" aspect="aspect-[16/8]" value={d.image} onChange={(v) => set({ image: v })} />
        <div>
          <label className="label" htmlFor="b-name">Name</label>
          <input id="b-name" className="input" value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} placeholder="e.g. Lepak Set" />
          <FieldError message={errors.get("name")} />
        </div>
        <div>
          <label className="label" htmlFor="b-desc">Description</label>
          <textarea id="b-desc" className="input resize-none" rows={2} value={d.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} placeholder="What do they get?" />
        </div>
        {shops.length > 1 && (
          <div>
            <label className="label" htmlFor="b-shop">Shop</label>
            <select
              id="b-shop"
              className="input"
              value={d.shopId}
              onChange={(e) => {
                // Items and categories belong to one shop, so they start over.
                set({ shopId: Number(e.target.value), choices: d.choices.map((c) => ({ ...c, items: {}, categoryIds: [] })) });
              }}
            >
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <span className="label">Bundle price</span>
          <RmBox sen={d.price} label="Bundle price in ringgit" onSen={(price) => set({ price })} />
          <FieldError message={errors.get("price")} />
        </div>

        <div>
          <p className="text-sm font-extrabold">What&apos;s in the bundle</p>
          <p className="mt-0.5 text-xs text-mute">Customers go through these from top to bottom.</p>
          {!menu ? (
            <div className="mt-3 grid place-items-center rounded-2xl border border-line py-10 text-mute">{error ? <span className="text-sm">The menu did not load.</span> : <Loader2 className="animate-spin" />}</div>
          ) : (
            <div className="mt-3 space-y-3">
              {d.choices.map((c, i) => (
                <ChoiceCard
                  key={c.id}
                  c={c}
                  index={i}
                  last={i === d.choices.length - 1}
                  menu={menu}
                  open={openId === c.id}
                  error={errors.get(c.id)}
                  onOpen={() => setOpenId(openId === c.id ? null : c.id)}
                  onChange={(patch) => setChoice(c.id, patch)}
                  onMove={(by) => move(i, by)}
                  onRemove={() => set({ choices: d.choices.filter((x) => x.id !== c.id) })}
                />
              ))}
            </div>
          )}
          <FieldError message={errors.get("choices")} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost px-3" disabled={!menu || d.choices.length >= 10} onClick={() => addChoice("choice")}><Plus size={16} /> Add choice</button>
            <button type="button" className="btn-ghost px-3" disabled={!menu || d.choices.length >= 10} onClick={() => addChoice("addons")}><Plus size={16} /> Add add-ons</button>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 rounded-2xl bg-stone-50 p-4">
          <span><span className="block text-sm font-semibold">Available</span><span className="text-xs text-mute">Turn off to hide it from the menu</span></span>
          <Toggle checked={d.isAvailable} onChange={(isAvailable) => set({ isAvailable })} label="Available" />
        </label>
      </form>
    </Drawer>
  );
}

function ChoiceCard({ c, index, last, menu, open, error, onOpen, onChange, onMove, onRemove }: { c: ChoiceDraft; index: number; last: boolean; menu: Menu; open: boolean; error?: string; onOpen: () => void; onChange: (patch: Partial<ChoiceDraft>) => void; onMove: (by: number) => void; onRemove: () => void }) {
  const count = choiceOptions(c, menu.products).length;
  const from = c.mode === "items"
    ? `${count} item${count === 1 ? "" : "s"}`
    : c.wholeMenu ? "the whole menu" : menu.categories.filter((k) => c.categoryIds.includes(k.id)).map((k) => k.name).join(", ") || "no category yet";

  return (
    <div className={`rounded-2xl border ${error ? "border-rose-300" : "border-line"}`}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-extrabold text-brand-600">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">{c.name || "New choice"}</span>
          <span className="block truncate text-xs text-mute">{pickRule(c)} from {from}</span>
        </span>
        {open ? <ChevronUp size={18} className="shrink-0 text-mute" /> : <ChevronDown size={18} className="shrink-0 text-mute" />}
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-4 py-4">
          <div>
            <label className="label" htmlFor={`choice-${c.id}`}>Choice name</label>
            <input id={`choice-${c.id}`} className="input" maxLength={50} placeholder="e.g. Choose your main" value={c.name} onChange={(e) => onChange({ name: e.target.value })} />
          </div>
          <div>
            <span className="label">Customers can pick</span>
            <div role="group" aria-label="Customers can pick" className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1">
              {([["items", "Specific items", "You choose them"], ["categories", "Anything", "From a category"]] as const).map(([mode, title, hint]) => (
                <button key={mode} type="button" aria-pressed={c.mode === mode} onClick={() => onChange({ mode })} className={`rounded-xl px-2 py-2 transition ${c.mode === mode ? "bg-white shadow-card" : "text-stone-600 hover:text-ink"}`}>
                  <span className="block text-sm font-bold">{title}</span>
                  <span className={`block text-[11px] ${c.mode === mode ? "text-brand-600" : "text-mute"}`}>{hint}</span>
                </button>
              ))}
            </div>
          </div>
          {c.mode === "items" ? (
            <ItemPicker c={c} menu={menu} onItems={(items) => onChange({ items })} />
          ) : (
            <>
              <CategoryPicker c={c} categories={menu.categories} onChange={onChange} />
              <CategoryPrice c={c} products={menu.products} onChange={onChange} />
            </>
          )}
          <div className="space-y-3 rounded-2xl bg-stone-50 p-4">
            <div className="flex items-center justify-between gap-4">
              <span><span className="block text-sm font-semibold">How many</span><span className="text-xs text-mute">{pickRule(c)}</span></span>
              <span className="flex items-center gap-1">
                <SquareButton label="Fewer picks" disabled={c.max <= 1} onClick={() => onChange({ max: c.max - 1 })}><Minus size={15} /></SquareButton>
                <span className="w-7 text-center text-sm font-extrabold">{c.max}</span>
                <SquareButton label="More picks" disabled={c.max >= 10} onClick={() => onChange({ max: c.max + 1 })}><Plus size={15} /></SquareButton>
              </span>
            </div>
            <label className="flex items-center justify-between gap-4">
              <span><span className="block text-sm font-semibold">Required</span><span className="text-xs text-mute">Turn off for add-ons</span></span>
              <Toggle checked={c.required} onChange={(required) => onChange({ required })} label="Required" />
            </label>
          </div>
          <div className="flex items-center gap-1">
            <SquareButton label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={15} /></SquareButton>
            <SquareButton label="Move down" disabled={last} onClick={() => onMove(1)}><ArrowDown size={15} /></SquareButton>
            <button type="button" onClick={onRemove} className="btn ml-auto px-3 text-rose-600 hover:bg-rose-50"><Trash2 size={15} /> Remove</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="px-4 pb-3 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}

function ItemPicker({ c, menu, onItems }: { c: ChoiceDraft; menu: Menu; onItems: (items: ChoiceDraft["items"]) => void }) {
  const chosen = menu.products.filter((p) => p.id in c.items);
  const rest = menu.products.filter((p) => !(p.id in c.items));
  const [adding, setAdding] = useState(!chosen.length);
  const groups = [...menu.categories.map((k) => ({ id: k.id as number | null, name: k.name })), { id: null, name: "No category" }]
    .map((g) => ({ ...g, items: rest.filter((p) => p.categoryId === g.id) }))
    .filter((g) => g.items.length);
  const drop = (id: number) => onItems(Object.fromEntries(Object.entries(c.items).filter(([key]) => Number(key) !== id)));

  return (
    <div>
      <span className="label">Items they can choose</span>
      {menu.products.length === 0 && <p className="text-sm text-mute">This shop has no items yet. Add them in the Items tab first.</p>}
      {chosen.length > 0 && (
        <div className="divide-y divide-line rounded-2xl border border-line">
          {chosen.map((p) => <ItemRule key={p.id} product={p} value={c.items[p.id] ?? null} onChange={(v) => onItems({ ...c.items, [p.id]: v })} onRemove={() => drop(p.id)} />)}
        </div>
      )}
      {rest.length > 0 && ((adding || !chosen.length) ? (
        <div className="mt-2 rounded-2xl bg-stone-50 p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold">Tap items to add</p>
            {chosen.length > 0 && <button type="button" onClick={() => setAdding(false)} className="px-2 py-1 text-sm font-bold text-brand-600">Done</button>}
          </div>
          {groups.map((g) => (
            <div key={g.id ?? "none"}>
              <p className="mt-3 mb-1.5 text-xs font-bold text-mute">{g.name}</p>
              <div className="flex flex-wrap gap-2">
                {g.items.map((p) => (
                  // Add-ons usually cost what the menu says; required picks are usually part of the price.
                  <button key={p.id} type="button" aria-label={`Add ${p.name}`} onClick={() => { setAdding(true); onItems({ ...c.items, [p.id]: c.required ? 0 : p.price }); }} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-2 text-left text-[13px] font-semibold hover:border-brand-500">
                    <Plus size={14} className="shrink-0 text-brand-500" /> {p.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="btn-ghost mt-2 w-full"><Plus size={16} /> Add items</button>
      ))}
    </div>
  );
}

/** One allowed item: part of the bundle price, or an extra charge on top. */
function ItemRule({ product: p, value, onChange, onRemove }: { product: Product; value: number | null; onChange: (sen: number | null) => void; onRemove: () => void }) {
  const [extra, setExtra] = useState(value !== 0);
  return (
    <div className="p-3">
      <div className="flex items-center gap-3">
        <Img src={p.image} alt="" className="h-10 w-10 shrink-0 rounded-lg" iconSize={16} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{p.name}</p>
          <p className="text-xs text-mute">Menu price {rm(p.price)}{p.isAvailable ? "" : " · Sold out now"}</p>
        </div>
        <button type="button" onClick={onRemove} aria-label={`Remove ${p.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-mute hover:bg-stone-100"><X size={16} /></button>
      </div>
      <div className="mt-2.5">
        <Pair label={`Price of ${p.name} in this bundle`} value={extra} off="Included" on="Extra charge" onChange={(v) => { setExtra(v); onChange(v ? null : 0); }} />
      </div>
      {extra && <div className="mt-2"><RmBox plus sen={value} label={`Extra charge for ${p.name} in ringgit`} onSen={onChange} /></div>}
    </div>
  );
}

function CategoryPicker({ c, categories, onChange }: { c: ChoiceDraft; categories: Category[]; onChange: (patch: Partial<ChoiceDraft>) => void }) {
  const chip = (on: boolean) => `rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-ink text-white" : "bg-stone-100 text-stone-600"}`;
  function flip(id: number) {
    // Tapping a category while the whole menu is on takes that one out.
    if (c.wholeMenu) return onChange({ wholeMenu: false, categoryIds: categories.map((k) => k.id).filter((k) => k !== id) });
    onChange({ categoryIds: c.categoryIds.includes(id) ? c.categoryIds.filter((k) => k !== id) : [...c.categoryIds, id] });
  }
  return (
    <div>
      <span className="label">Categories</span>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={c.wholeMenu} onClick={() => onChange({ wholeMenu: !c.wholeMenu, categoryIds: [] })} className={chip(c.wholeMenu)}>Whole menu</button>
        {categories.map((k) => {
          const on = c.wholeMenu || c.categoryIds.includes(k.id);
          return <button key={k.id} type="button" aria-pressed={on} onClick={() => flip(k.id)} className={chip(on)}>{k.name}</button>;
        })}
      </div>
    </div>
  );
}

/** For "anything from a category": is every item included, or only up to a price? */
function CategoryPrice({ c, products, onChange }: { c: ChoiceDraft; products: Product[]; onChange: (patch: Partial<ChoiceDraft>) => void }) {
  const options = choiceOptions(c, products);
  return (
    <div>
      <span className="label">Pricier items</span>
      <Pair label="Pricier items" value={c.capped} off="All included" on="Charge extra" onChange={(capped) => onChange({ capped })} />
      {c.capped && (
        <div className="mt-3">
          <p className="mb-1.5 text-[13px] text-stone-700">Included if the menu price is up to</p>
          <RmBox sen={c.includedUpTo} label="Included up to this menu price, in ringgit" onSen={(includedUpTo) => onChange({ includedUpTo })} />
          <p className="mt-1.5 text-xs text-mute">Above that, customers pay only the difference.</p>
        </div>
      )}
      {options.length > 0 && (
        <div className="mt-3 rounded-2xl bg-stone-50 px-4 py-3">
          <p className="text-xs font-bold text-mute">What customers will see</p>
          <div className="max-h-64 overflow-y-auto">
            {options.map(({ product: p, extra }) => (
              <div key={p.id} className="mt-2 flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0"><span className="font-semibold">{p.name}</span> <span className="text-xs text-mute">{rm(p.price)}</span></span>
                <span className={`shrink-0 font-bold ${extra ? "text-brand-600" : "text-emerald-700"}`}>{extra ? `+${rm(extra)}` : "Included"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Two-way switch where each side says in words what the customer pays. */
function Pair({ label, value, off, on, onChange }: { label: string; value: boolean; off: string; on: string; onChange: (v: boolean) => void }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1">
      {([[false, off], [true, on]] as const).map(([v, text]) => (
        <button key={text} type="button" aria-pressed={value === v} onClick={() => value !== v && onChange(v)} className={`rounded-lg px-3 py-2 text-[13px] font-bold whitespace-nowrap transition ${value === v ? "bg-white text-ink shadow-card" : "text-mute hover:text-ink"}`}>{text}</button>
      ))}
    </div>
  );
}

/** Ringgit box that keeps the typed text and reports sen. */
function RmBox({ sen, onSen, label, plus }: { sen: number | null; onSen: (sen: number | null) => void; label: string; plus?: boolean }) {
  const [text, setText] = useState(sen === null || !Number.isFinite(sen) ? "" : (sen / 100).toFixed(2));
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-bold text-mute">{plus ? "+ RM" : "RM"}</span>
      <input
        aria-label={label}
        inputMode="decimal"
        placeholder="0.00"
        value={text}
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d.]/g, "");
          setText(next);
          onSen(toSen(next));
        }}
        className={`input font-bold ${plus ? "pl-14" : "pl-11"}`}
      />
    </div>
  );
}

function SquareButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-white hover:bg-stone-50 disabled:opacity-40">{children}</button>;
}

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">{message}</p> : null;
}
