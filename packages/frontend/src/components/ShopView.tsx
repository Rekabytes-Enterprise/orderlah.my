"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, Clock, Info, MapPin, Navigation2, Phone, Plus, Search, Share2, Star, TicketPercent, X } from "lucide-react";
import type { Bundle, Product, ShopDetail, VoucherOffer } from "../lib/types";
import { canOrder } from "../lib/bundle";
import { rm } from "../lib/format";
import { useCart } from "../lib/cart";
import { Img } from "./Img";
import { BundleSheet } from "./BundleSheet";
import { ProductSheet } from "./ProductSheet";
import { CartBar } from "./CartBar";

type Section = { id: string; name: string; items: Product[]; bundles?: Bundle[] };

export function ShopView({ shop, initialItem }: { shop: ShopDetail; initialItem: number | null }) {
  const router = useRouter();
  const { qtyOf } = useCart();
  const [selected, setSelected] = useState<Product | null>(() => shop.products.find((p) => p.id === initialItem) ?? null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [about, setAbout] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [activeTab, setActiveTab] = useState("");
  const [tabsOverflow, setTabsOverflow] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

  const sections = useMemo<Section[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (p: { name: string; description: string }) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
    const list: Section[] = [];
    const bundles = shop.bundles.filter(match);
    if (bundles.length) list.push({ id: "bundles", name: "Bundles", items: [], bundles });
    const featured = shop.products.filter((p) => p.isFeatured && p.isAvailable && match(p));
    if (featured.length && !q) list.push({ id: "popular", name: "Popular", items: featured });
    for (const c of shop.categories) {
      const items = shop.products.filter((p) => p.categoryId === c.id && match(p));
      if (items.length) list.push({ id: `c${c.id}`, name: c.name, items });
    }
    const loose = shop.products.filter((p) => p.categoryId === null && match(p));
    if (loose.length) list.push({ id: "more", name: "More", items: loose });
    return list;
  }, [shop, query]);

  // Highlight the last section whose heading has passed under the sticky bar.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let current = sections[0]?.id ?? "";
        for (const s of sections) {
          const el = document.getElementById(s.id);
          if (el && el.getBoundingClientRect().top <= 150) current = s.id;
        }
        setActiveTab(current);
      });
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
    };
  }, [sections]);

  // Show the sideways-scroll fade only while the strip actually overflows.
  useEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return;
    const check = () => setTabsOverflow(strip.scrollWidth - strip.scrollLeft - strip.clientWidth > 8);
    check();
    strip.addEventListener("scroll", check, { passive: true });
    const observer = new ResizeObserver(check);
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", check);
      observer.disconnect();
    };
  }, [sections]);

  // Centre the active chip in the strip only. scrollIntoView would also
  // scroll the window, which fights the user's touch scroll on every
  // category change.
  useEffect(() => {
    const strip = tabsRef.current;
    const el = strip?.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    if (!strip || !el) return;
    const left = el.offsetLeft - (strip.clientWidth - el.clientWidth) / 2;
    strip.scrollTo({ left, behavior: "smooth" });
  }, [activeTab]);

  function close() {
    setSelected(null);
    if (initialItem) router.replace(`/shop/${shop.slug}`, { scroll: false });
  }

  async function share() {
    const url = window.location.origin + `/shop/${shop.slug}`;
    if (navigator.share) await navigator.share({ title: shop.name, text: shop.tagline, url }).catch(() => undefined);
    else await navigator.clipboard?.writeText(url);
  }

  return (
    <main className="mx-auto max-w-6xl pb-32 md:px-6">
      {/* Cover */}
      <div className="relative h-56 md:mt-6 md:h-72 md:overflow-hidden md:rounded-[28px]">
        <Img src={shop.cover} alt="" className="h-full w-full" iconSize={48} />
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/10" />
        <div className="absolute inset-x-0 top-0 flex justify-between p-4 pt-[max(env(safe-area-inset-top),1rem)]">
          <Link href="/" aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-card backdrop-blur">
            <ChevronLeft size={22} />
          </Link>
          <div className="flex gap-2">
            <button onClick={() => setSearching((v) => !v)} aria-label="Search menu" className="grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-card">
              <Search size={18} />
            </button>
            <button onClick={share} aria-label="Share" className="grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-card">
              <Share2 size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Profile card */}
      <section className="relative z-10 -mt-10 px-4 md:-mt-16 md:px-8">
        <div className="rounded-3xl bg-white p-5 shadow-card">
          <div className="flex items-start gap-4">
            <Img src={shop.logo} alt="" className="-mt-12 h-20 w-20 shrink-0 rounded-3xl border-4 border-white shadow-card" />
            <div className="min-w-0 flex-1">
              <h1 className="text-[22px] leading-tight font-extrabold tracking-tight md:text-3xl">{shop.name}</h1>
              <p className="mt-0.5 text-sm text-mute">{shop.tagline}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1 font-bold">
              <Star size={15} className="fill-amber-400 text-amber-400" /> {shop.rating.toFixed(1)}
            </span>
            <span className="inline-flex items-center gap-1 text-mute">
              <Clock size={15} /> Ready in ~{shop.prepTimeMin} min
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${shop.isOpen ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
              {shop.isOpen ? "Open now" : "Closed"}
            </span>
            <button onClick={() => setAbout(true)} className="ml-auto inline-flex items-center gap-1 font-semibold text-brand-600">
              <Info size={15} /> Shop info
            </button>
          </div>
          <div className="mt-4 grid gap-2 text-center text-xs font-semibold" style={{ gridTemplateColumns: `repeat(${[shop.acceptsDelivery, shop.acceptsPickup, shop.acceptsDineIn].filter(Boolean).length || 1}, minmax(0, 1fr))` }}>
            {shop.acceptsDelivery && <div className="rounded-2xl bg-canvas px-3 py-2.5">Delivery</div>}
            {shop.acceptsPickup && <div className="rounded-2xl bg-canvas px-3 py-2.5">Self pickup</div>}
            {shop.acceptsDineIn && <div className="rounded-2xl bg-canvas px-3 py-2.5">Dine-in</div>}
          </div>
          {!shop.isOpen && (
            <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">This cafe is closed right now. You can browse the menu and order when they open.</p>
          )}
        </div>
      </section>

      {/* Active vouchers, tap to copy — between the profile and the menu tabs. */}
      {shop.vouchers.length > 0 && (
        <section className="mt-4 px-4 md:px-0">
          <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
            {shop.vouchers.map((v) => <VoucherCard key={v.code} voucher={v} />)}
          </div>
        </section>
      )}

      {/* Sticky tabs */}
      <div className="sticky top-0 z-20 mt-4 border-b border-line bg-canvas/90 backdrop-blur-xl md:top-16">
        {searching && (
          <div className="flex items-center gap-2 px-4 pt-3 md:px-0">
            <div className="relative flex-1">
              <Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-mute" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search in ${shop.name}`} className="input py-2.5 pl-10" />
            </div>
            <button onClick={() => { setQuery(""); setSearching(false); }} className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-card" aria-label="Close search">
              <X size={18} />
            </button>
          </div>
        )}
        {/* Edge fades hint that the strip scrolls sideways to more tabs. */}
        <div className="relative">
          <div ref={tabsRef} className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3 md:px-0">
            {sections.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                data-tab={s.id}
                onClick={() => setActiveTab(s.id)}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${activeTab === s.id ? "bg-ink text-white" : "bg-white text-ink shadow-card hover:bg-stone-50"}`}
              >
                {s.name}
              </a>
            ))}
          </div>
          {tabsOverflow && (
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-canvas to-transparent" />
          )}
        </div>
      </div>

      {/* Menu */}
      <div className="px-4 md:px-0">
        {sections.length === 0 && <p className="py-16 text-center text-mute">No items match “{query}”.</p>}
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="pt-6">
            <h2 className="text-lg font-extrabold tracking-tight">{s.name}</h2>
            {s.bundles ? (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {s.bundles.map((b) => <BundleCard key={b.id} bundle={b} soldOut={!canOrder(b, shop.products)} onChoose={() => setBundle(b)} />)}
              </div>
            ) : s.id === "popular" ? (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {s.items.map((p) => (
                  <button key={p.id} onClick={() => setSelected(p)} className="group overflow-hidden rounded-3xl bg-white text-left shadow-card">
                    <div className="relative">
                      <Img src={p.image} alt={p.name} className="aspect-[4/3] w-full transition duration-500 group-hover:scale-[1.04]" />
                      <QtyBadge qty={qtyOf(p.id)} />
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-1 font-bold">{p.name}</p>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="font-bold text-brand-600">{rm(p.price)}</span>
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-500 text-white"><Plus size={16} strokeWidth={2.6} /></span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-2 grid gap-x-8 md:grid-cols-2">
                {s.items.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => p.isAvailable && setSelected(p)}
                    disabled={!p.isAvailable}
                    className="flex w-full gap-4 border-b border-line py-4 text-left last:border-0 disabled:opacity-55"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{p.name}</p>
                      <p className="mt-1 line-clamp-2 text-sm text-mute">{p.description}</p>
                      <p className="mt-2 font-bold">{p.isAvailable ? rm(p.price) : <span className="text-mute">Sold out</span>}</p>
                    </div>
                    <div className="relative shrink-0">
                      <Img src={p.image} alt={p.name} className={`h-24 w-24 rounded-2xl ${p.isAvailable ? "" : "grayscale"}`} />
                      {p.isAvailable && (
                        <span className="absolute -right-1.5 -bottom-1.5 grid h-9 w-9 place-items-center rounded-full border-4 border-canvas bg-brand-500 text-white">
                          <Plus size={16} strokeWidth={2.8} />
                        </span>
                      )}
                      <QtyBadge qty={qtyOf(p.id)} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {selected && <ProductSheet product={selected} shop={shop} onClose={close} />}
      {bundle && <BundleSheet bundle={bundle} shop={shop} onClose={() => setBundle(null)} />}
      {about && <AboutSheet shop={shop} onClose={() => setAbout(false)} />}
      <CartBar />
    </main>
  );
}

function BundleCard({ bundle: b, soldOut, onChoose }: { bundle: Bundle; soldOut: boolean; onChoose: () => void }) {
  return (
    <button disabled={soldOut} onClick={onChoose} className="group overflow-hidden rounded-3xl bg-white text-left shadow-card disabled:opacity-55">
      <Img src={b.image} alt="" className={`aspect-[16/7] w-full ${soldOut ? "grayscale" : ""}`} iconSize={40} />
      <div className="p-4">
        <p className="font-bold">{b.name}</p>
        {b.description && <p className="mt-1 line-clamp-2 text-sm text-mute">{b.description}</p>}
        <div className="mt-3 flex items-center justify-between">
          <span className={`font-bold ${soldOut ? "text-mute" : "text-brand-600"}`}>{soldOut ? "Sold out" : `From ${rm(b.price)}`}</span>
          {!soldOut && <span className="rounded-full bg-brand-500 px-4 py-2 text-sm font-bold text-white">Choose</span>}
        </div>
      </div>
    </button>
  );
}

function QtyBadge({ qty }: { qty: number }) {
  if (!qty) return null;
  return (
    <span className="absolute top-2 left-2 grid h-7 min-w-7 place-items-center rounded-full bg-ink px-2 text-xs font-bold text-white shadow animate-pop">
      {qty}x
    </span>
  );
}

function AboutSheet({ shop, onClose }: { shop: ShopDetail; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 animate-fade md:items-center" onClick={onClose}>
      <div className="pb-safe w-full max-w-lg rounded-t-[28px] bg-white p-6 animate-sheet md:rounded-[28px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-extrabold">About {shop.name}</h3>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-stone-100" aria-label="Close"><X size={18} /></button>
        </div>
        <p className="mt-3 leading-relaxed text-stone-600">{shop.description || shop.tagline}</p>
        <ul className="mt-5 space-y-3 text-sm">
          {shop.address && (
            <li className="flex gap-3">
              <MapPin size={18} className="shrink-0 text-brand-500" />
              <span>{shop.address}{shop.district ? `, ${shop.district}` : ""}</span>
            </li>
          )}
          {shop.hours && <li className="flex gap-3"><Clock size={18} className="shrink-0 text-brand-500" />{shop.hours}</li>}
          {shop.phone && (
            <li className="flex gap-3">
              <Phone size={18} className="shrink-0 text-brand-500" />
              <a href={`tel:${shop.phone.replace(/\s/g, "")}`} className="font-semibold text-brand-600">{shop.phone}</a>
            </li>
          )}
        </ul>
        {shop.wazeUrl ? (
          <a target="_blank" rel="noreferrer" href={shop.wazeUrl} className="btn-primary mt-6 w-full">
            <Navigation2 size={17} /> Open in Waze
          </a>
        ) : shop.address ? (
          <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`} className="btn-primary mt-6 w-full">
            Get directions
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** One offer tile on the shop page: code, discount, terms, tap to copy. */
function VoucherCard({ voucher }: { voucher: VoucherOffer }) {
  const [copied, setCopied] = useState(false);
  const discount = voucher.kind === "percent" ? `${voucher.value}% off` : `${rm(voucher.value)} off`;
  const terms = [
    voucher.cap ? `max ${rm(voucher.cap)}` : null,
    voucher.minSpend ? `min ${rm(voucher.minSpend)}` : null,
    voucher.validTo ? `till ${new Date(voucher.validTo * 1000).toLocaleDateString("en-MY", { day: "numeric", month: "short" })}` : null,
  ].filter(Boolean).join(" · ");

  async function grab() {
    await navigator.clipboard?.writeText(voucher.code).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      type="button"
      onClick={grab}
      className="flex w-64 shrink-0 items-center gap-3 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/50 px-4 py-3 text-left transition hover:bg-brand-50"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-brand-500 shadow-card">
        {copied ? <Check size={18} className="text-emerald-500" /> : <TicketPercent size={18} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm font-extrabold">{voucher.code}</span>
          <span className="text-sm font-bold text-brand-600">{discount}</span>
        </span>
        <span className="mt-0.5 block truncate text-[11px] text-mute">
          {terms} · {copied ? "Copied!" : "tap to copy"}
        </span>
      </span>
    </button>
  );
}
