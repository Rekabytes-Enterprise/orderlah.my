import Link from "next/link";
import { ArrowRight, Croissant, CupSoda, Leaf, MapPin, Search, Coffee, CakeSlice, Egg, Sparkles, Clock3, Wallet } from "lucide-react";
import { getDistricts, getProducts, getShops } from "../lib/server";
import { ShopCard } from "../components/ShopCard";
import { ProductTile } from "../components/ProductTile";
import { Logo } from "../components/Logo";

export const dynamic = "force-dynamic";

const CATEGORIES = [
  { label: "Coffee", q: "latte", icon: Coffee, tone: "bg-amber-50 text-amber-700" },
  { label: "Iced", q: "iced", icon: CupSoda, tone: "bg-sky-50 text-sky-700" },
  { label: "Matcha", q: "matcha", icon: Leaf, tone: "bg-emerald-50 text-emerald-700" },
  { label: "Pastries", q: "croissant", icon: Croissant, tone: "bg-orange-50 text-orange-700" },
  { label: "Cakes", q: "cake", icon: CakeSlice, tone: "bg-rose-50 text-rose-700" },
  { label: "Brunch", q: "toast", icon: Egg, tone: "bg-yellow-50 text-yellow-700" },
];

const PROMOS = [
  { title: "Order ahead, skip the queue", body: "Your drink is ready when you walk in.", icon: Clock3, bg: "from-brand-500 to-rose-500" },
  { title: "Pay at the counter", body: "No card needed. Just show your order code.", icon: Wallet, bg: "from-stone-900 to-stone-700" },
  { title: "Fresh bakes every morning", body: "Croissants out of the oven from 7:30 AM.", icon: Sparkles, bg: "from-amber-500 to-orange-600" },
];

export default async function Home({ searchParams }: { searchParams: Promise<{ district?: string }> }) {
  const district = ((await searchParams).district ?? "").slice(0, 60);
  const [shops, featured, districts] = await Promise.all([
    getShops("", district),
    getProducts({ featured: true, limit: 12 }),
    getDistricts(),
  ]);
  return (
    <main className="mx-auto max-w-6xl pb-28 md:px-6 md:pb-16">
      {/* Mobile header */}
      <section className="bg-gradient-to-b from-brand-50 to-canvas px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-2 md:hidden">
        <div className="flex items-center justify-between py-2">
          <Logo />
          <Link href={district ? "/" : "/search"} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold shadow-card">
            <MapPin size={13} className="text-brand-500" /> {district || "All areas"}
          </Link>
        </div>
      </section>

      <section className="px-5 pt-3 md:px-0 md:pt-10">
        <h1 className="text-[26px] leading-tight font-extrabold tracking-tight md:text-4xl">
          What are you <span className="text-brand-500">craving</span> today?
        </h1>
        <Link href="/search" className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 text-mute shadow-card transition hover:border-brand-200 md:max-w-xl">
          <Search size={19} className="text-brand-500" />
          <span className="text-[15px]">Search cafes, drinks or pastries</span>
        </Link>
      </section>

      <section className="no-scrollbar mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 scroll-px-5 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:scroll-p-0">
        {PROMOS.map(({ title, body, icon: Icon, bg }) => (
          <div key={title} className={`relative w-[82%] shrink-0 snap-start overflow-hidden rounded-3xl bg-gradient-to-br ${bg} p-5 text-white md:w-auto`}>
            <Icon size={72} strokeWidth={1.2} className="absolute -right-3 -bottom-3 text-white/15" />
            <p className="max-w-[80%] text-lg leading-snug font-extrabold">{title}</p>
            <p className="mt-1 max-w-[85%] text-sm text-white/85">{body}</p>
          </div>
        ))}
      </section>

      <section className="mt-7 px-5 md:px-0">
        <div className="no-scrollbar flex gap-3 overflow-x-auto md:grid md:grid-cols-6">
          {CATEGORIES.map(({ label, q, icon: Icon, tone }) => (
            <Link key={label} href={`/search?q=${q}`} className="flex w-[72px] shrink-0 flex-col items-center gap-2 md:w-auto">
              <span className={`grid h-16 w-16 place-items-center rounded-2xl ${tone} transition hover:scale-105`}>
                <Icon size={26} strokeWidth={1.8} />
              </span>
              <span className="text-xs font-semibold">{label}</span>
            </Link>
          ))}
        </div>
      </section>

      {featured.length > 0 && (
        <section className="mt-8">
          <div className="flex items-end justify-between px-5 md:px-0">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">Popular right now</h2>
              <p className="text-sm text-mute">Most-loved picks from local cafes</p>
            </div>
          </div>
          <div className="no-scrollbar mt-4 flex gap-4 overflow-x-auto px-5 md:grid md:grid-cols-6 md:px-0">
            {featured.map((p) => (
              <div key={p.id} className="w-[150px] shrink-0 md:w-auto">
                <ProductTile product={p} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-9 px-5 md:px-0">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight">
              {district ? `Cafes in ${district}` : "Browse cafes"}
            </h2>
            <p className="text-sm text-mute">{shops.length} places ready for pickup and dine-in</p>
          </div>
          {district && (
            <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-brand-600">
              All areas <ArrowRight size={15} />
            </Link>
          )}
        </div>

        {districts.length > 0 && (
          <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1">
            <Link
              href="/"
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${!district ? "border border-transparent bg-ink text-white" : "border border-line bg-white text-ink/70 hover:border-brand-200 hover:text-ink"}`}
            >
              All
            </Link>
            {districts.map((d) => (
              <Link
                key={d}
                href={`/?district=${encodeURIComponent(d)}`}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${d === district ? "border border-transparent bg-ink text-white" : "border border-line bg-white text-ink/70 hover:border-brand-200 hover:text-ink"}`}
              >
                {d}
              </Link>
            ))}
          </div>
        )}

        {shops.length === 0 ? (
          <p className="mt-6 rounded-3xl bg-white p-8 text-center text-mute shadow-card">
            {district ? `No cafes in ${district} yet.` : "No cafes yet. Check back soon."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:gap-7 lg:grid-cols-3">
            {shops.map((s) => (
              <ShopCard key={s.id} shop={s} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
