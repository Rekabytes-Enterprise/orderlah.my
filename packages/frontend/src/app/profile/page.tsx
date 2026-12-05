import { cookies } from "next/headers";
import Link from "next/link";
import { ArrowLeftRight, Gift, RotateCcw, Sparkles, User } from "lucide-react";
import { customerSignedIn, customerToken } from "../../lib/auth.server";
import { getLoyalty } from "../../lib/server";
import { rm, timeAgo } from "../../lib/format";
import type { LoyaltyEntry } from "../../lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profile" };

const REASON: Record<LoyaltyEntry["reason"], { label: (code: string | null) => string; icon: typeof Gift; tone: string }> = {
  earned: { label: (c) => (c ? `Cashback · ${c}` : "Cashback earned"), icon: Gift, tone: "bg-emerald-50 text-emerald-600" },
  redeemed: { label: (c) => (c ? `Redeemed · ${c}` : "Redeemed at checkout"), icon: ArrowLeftRight, tone: "bg-brand-50 text-brand-600" },
  reversed: { label: (c) => (c ? `Reversed · ${c}` : "Reversed"), icon: RotateCcw, tone: "bg-stone-100 text-stone-500" },
};

export default async function ProfilePage() {
  const signedIn = await customerSignedIn();
  let loyalty = null;
  if (signedIn) {
    const token = await customerToken();
    loyalty = await getLoyalty(token).catch(() => null);
  }
  const next = encodeURIComponent("/profile");

  return (
    <main className="mx-auto max-w-2xl px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-28 md:pt-8">
      <h1 className="text-2xl font-extrabold tracking-tight">Profile</h1>

      {!signedIn && (
        <section className="mt-6 rounded-3xl bg-white p-8 text-center shadow-card">
          <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-brand-50 text-brand-500"><User size={34} strokeWidth={1.6} /></span>
          <h2 className="mt-5 text-xl font-extrabold">Sign in to see your cashback</h2>
          <p className="mt-2 text-sm text-mute">Points are tied to your Reka Bytes account, so they follow you across devices.</p>
          <a href={`/auth/start?next=${next}`} className="btn-primary mt-6 inline-flex px-8">Sign in with Reka Bytes</a>
        </section>
      )}

      {signedIn && !loyalty && (
        <section className="mt-6 rounded-3xl bg-rose-50 p-6 text-center text-sm font-semibold text-rose-700">
          We could not load your points. Pull to refresh or try again in a moment.
        </section>
      )}

      {loyalty && (
        <>
          {/* Cashback header */}
          <section className="mt-6 rounded-[28px] bg-gradient-to-br from-brand-500 to-rose-500 p-6 text-white shadow-float">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white/80"><Sparkles size={14} /> Cashback balance</p>
            <p className="mt-2 text-4xl font-extrabold tracking-tight">{rm(loyalty.valueSen)}</p>
            <p className="mt-1 text-sm text-white/85">{loyalty.balance.toLocaleString("en-MY")} points · 2 earned per RM 1 spent · 100 points = RM 1</p>
            <Link href="/search" className="mt-4 inline-flex items-center gap-1 rounded-full bg-white/15 px-4 py-2 text-sm font-bold transition hover:bg-white/25">Spend it at a cafe</Link>
          </section>

          {/* Identity */}
          <section className="mt-4 flex items-center gap-4 rounded-3xl bg-white p-5 shadow-card">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-ink text-lg font-extrabold text-white">
              {loyalty.name.trim().slice(0, 1).toUpperCase() || <User size={22} />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold">{loyalty.name}</p>
              {loyalty.email && <p className="truncate text-sm text-mute">{loyalty.email}</p>}
            </div>
            <a href="/auth/signout" className="ml-auto shrink-0 rounded-full border border-line px-4 py-2 text-sm font-semibold text-mute transition hover:border-brand-200 hover:text-ink">Sign out</a>
          </section>

          {/* Rewards history */}
          <section className="mt-8">
            <h2 className="text-lg font-extrabold">Rewards history</h2>
            {loyalty.history.length === 0 ? (
              <p className="mt-3 rounded-3xl bg-white p-6 text-center text-sm text-mute shadow-card">No points yet. Complete an order and cashback lands here.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {loyalty.history.map((h, i) => {
                  const r = REASON[h.reason];
                  return (
                    <li key={i} className="flex items-center gap-4 rounded-3xl bg-white p-4 shadow-card">
                      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${r.tone}`}><r.icon size={18} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{r.label(h.orderCode)}</p>
                        <p className="text-sm text-mute">{timeAgo(h.createdAt)}</p>
                      </div>
                      <span className={`shrink-0 font-extrabold ${h.delta >= 0 ? "text-emerald-600" : "text-brand-600"}`}>{h.delta >= 0 ? "+" : ""}{h.delta.toLocaleString("en-MY")}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
