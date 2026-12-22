"use client";
import { useRef, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import type { Bundle, BundleChoice, ShopDetail } from "../lib/types";
import { choiceOptions, pickedCount, picksFrom, pricePicks, type Picks } from "../lib/bundle";
import { rm } from "../lib/format";
import { useCart, type CartLine } from "../lib/cart";
import { useLoginRequired } from "../lib/session";
import { Img } from "./Img";
import { NewBasketNote, NoteField, QtyBox, useSheet } from "./SheetParts";

/** Fills in a bundle. With `line` it changes one that is already in the basket. */
export function BundleSheet({ bundle: b, shop, line, onClose }: { bundle: Bundle; shop: ShopDetail; line?: CartLine; onClose: () => void }) {
  const { cart, add, replace, authRequired } = useCart();
  const loginRequired = useLoginRequired() || authRequired;
  const [picks, setPicks] = useState<Picks>(() => (line ? picksFrom(b, shop.products, line.picks) : {}));
  const [qty, setQty] = useState(line?.qty ?? 1);
  const [note, setNote] = useState(line?.note ?? "");
  const [tried, setTried] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useSheet(onClose);

  const { price, saving, lines } = pricePicks(b, shop.products, picks);
  const missing = b.choices.filter((c) => c.required && pickedCount(picks, c) < c.max);
  const left = missing.reduce((n, c) => n + c.max - pickedCount(picks, c), 0);
  const otherShop = cart && cart.shopId !== shop.id ? cart.shopName : null;

  const setCount = (c: BundleChoice, id: number, count: number) =>
    setPicks((all) => {
      const mine = { ...all[c.id] };
      if (count > 0) mine[id] = count;
      else delete mine[id];
      return { ...all, [c.id]: mine };
    });
  // Tapping an optional single pick again takes it off.
  const choose = (c: BundleChoice, id: number) => setPicks((all) => ({ ...all, [c.id]: all[c.id]?.[id] && !c.required ? {} : { [id]: 1 } }));

  function submit() {
    if (missing.length) {
      setTried(true);
      scroller.current?.querySelector(`[data-choice="${missing[0]!.id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (otherShop && !confirmSwitch) {
      setConfirmSwitch(true);
      return;
    }
    const next = { productId: null, bundleId: b.id, picks: lines, name: b.name, price, image: b.image, qty, note: note.trim() };
    if (line) replace(line.key, next);
    else add({ id: shop.id, slug: shop.slug, name: shop.name }, next);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 animate-fade md:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={b.name} className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white animate-sheet md:rounded-[28px]" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 z-10 grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-card">
          <X size={20} />
        </button>
        <div ref={scroller} className="overflow-y-auto pb-5">
          <Img src={b.image} alt={b.name} className="aspect-[16/8] w-full" iconSize={56} />
          <div className="px-6 pt-5">
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-2xl leading-tight font-extrabold tracking-tight">{b.name}</h3>
              <span className="shrink-0 text-xl font-extrabold">{rm(b.price)}</span>
            </div>
            {b.description && <p className="mt-2 leading-relaxed text-stone-600">{b.description}</p>}
            {b.choices.map((c) => (
              <ChoiceSection
                key={c.id}
                c={c}
                shop={shop}
                picks={picks[c.id] ?? {}}
                count={pickedCount(picks, c)}
                late={tried && missing.includes(c)}
                onChoose={(id) => choose(c, id)}
                onCount={(id, count) => setCount(c, id, count)}
              />
            ))}
            <NoteField note={note} onChange={setNote} />
            {confirmSwitch && otherShop && <NewBasketNote otherShop={otherShop} />}
          </div>
        </div>
        <div className="shrink-0 border-t border-line px-6 pt-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
          {!missing.length && saving > 0 && <p className="mb-3 text-center text-sm font-bold text-emerald-700">You save {rm(saving)} compared with buying separately</p>}
          <div className="flex items-center gap-3">
            <QtyBox qty={qty} onChange={setQty} />
            {loginRequired ? (
              <a href={`/auth/start?next=/shop/${shop.slug}`} className="btn-primary flex-1 justify-center px-5">Sign in to order</a>
            ) : (
              <button onClick={submit} className={`btn-primary min-w-0 flex-1 px-4 whitespace-nowrap ${left ? "" : "justify-between"}`}>
                {left ? `Pick ${left} more` : (
                  <>
                    <span>{line ? "Update" : confirmSwitch ? "Clear and add" : "Add"}</span>
                    <span>{rm(price * qty)}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ChoiceSection({ c, shop, picks, count, late, onChoose, onCount }: { c: BundleChoice; shop: ShopDetail; picks: Record<number, number>; count: number; late: boolean; onChoose: (id: number) => void; onCount: (id: number, count: number) => void }) {
  const full = count >= c.max;
  const badge = !c.required ? "Optional" : full ? "Done" : c.max === 1 ? "Required" : `${count} of ${c.max}`;
  const tone = !c.required ? "bg-stone-100 text-stone-600" : full ? "bg-emerald-100 text-emerald-800" : late ? "bg-rose-100 text-rose-700" : "bg-brand-50 text-brand-700";
  const rule = `${c.required ? `Pick ${c.max}` : `Pick up to ${c.max}`}${c.max > 1 ? ". Repeats are fine" : ""}`;

  return (
    <section data-choice={c.id} className="scroll-mt-10 pt-6">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-bold">{c.name}</h4>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${tone}`}>{badge}</span>
      </div>
      <p className={`mt-0.5 text-sm ${late ? "font-semibold text-rose-700" : "text-mute"}`}>{late ? `Pick ${c.max - count} more to continue` : rule}</p>
      <div className="mt-2 divide-y divide-line rounded-2xl border border-line">
        {choiceOptions(c, shop.products).map(({ product: p, extra }) => {
          const n = picks[p.id] ?? 0;
          const info = (
            <>
              <Img src={p.image} alt="" className="h-12 w-12 shrink-0 rounded-xl" iconSize={18} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.name}</span>
                <span className={`block text-sm ${extra && p.isAvailable ? "font-semibold text-brand-600" : "text-mute"}`}>{!p.isAvailable ? "Sold out" : extra ? `+${rm(extra)}` : "Included"}</span>
              </span>
            </>
          );
          return c.max === 1 ? (
            <button key={p.id} type="button" disabled={!p.isAvailable} aria-pressed={n > 0} onClick={() => onChoose(p.id)} className="flex w-full items-center gap-3 p-3 text-left disabled:opacity-50">
              {info}
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${n ? "border-brand-500 bg-brand-500 text-white" : "border-stone-300"}`}>{n > 0 && <Check size={14} strokeWidth={3.2} />}</span>
            </button>
          ) : (
            <div key={p.id} className={`flex items-center gap-3 p-3 ${p.isAvailable ? "" : "opacity-50"}`}>
              {info}
              {n > 0 && (
                <>
                  <RoundButton label={`Fewer ${p.name}`} onClick={() => onCount(p.id, n - 1)}><Minus size={15} strokeWidth={2.6} /></RoundButton>
                  <span className="w-4 text-center font-bold">{n}</span>
                </>
              )}
              <RoundButton label={`Add ${p.name}`} disabled={full || !p.isAvailable} onClick={() => onCount(p.id, n + 1)}><Plus size={15} strokeWidth={2.6} /></RoundButton>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RoundButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-white hover:bg-stone-50 disabled:opacity-35">{children}</button>;
}
