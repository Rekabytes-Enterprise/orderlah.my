import { Check } from "lucide-react";
import { shopApi } from "../../lib/api";
import type { Bundle, Shop } from "../../lib/types";
import { Img } from "../Img";
import type { Guide } from "./guide";

export const bundlesGuide: Guide = {
  id: "bundles",
  steps: [
    { title: "New: sell items as a bundle", body: "Make a set meal or a mix and match at one price. It shows first on your menu.", Picture: MenuPicture },
    { title: "Add what customers choose", body: "Pick the exact items yourself, or let them have anything from a category. Add-ons can be optional.", Picture: ChoicesPicture },
    { title: "Decide what costs extra", body: "Items are included in the bundle price unless you add an extra charge. Customers see it before they pick.", Picture: PricesPicture },
    { title: "See every pick on the order", body: "The order and the receipt list what to prepare, so there's no need to ask.", Picture: OrderPicture },
  ],
  action: { label: "Create a bundle", href: "/products?bundle=new" },
  async check() {
    const [shops, bundles] = await Promise.all([shopApi<Shop[]>("/shops"), shopApi<Bundle[]>("/bundles")]);
    if (bundles.length) return "skip";
    // Nothing to put in a bundle until there are products.
    return shops.some((s) => (s.productCount ?? 0) > 0) ? "show" : "later";
  },
};

// Small copies of the real screens, so the seller recognises them later.

function MenuPicture() {
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-card">
      <Img src={null} alt="" className="h-20 w-full" iconSize={28} />
      <div className="p-3.5">
        <p className="text-sm font-bold">Lepak Set</p>
        <p className="mt-0.5 text-xs text-mute">One main, any drink, and add-ons.</p>
        <div className="mt-2.5 flex items-center justify-between">
          <span className="text-sm font-bold text-brand-600">From RM 15.90</span>
          <span className="rounded-full bg-brand-500 px-3 py-1.5 text-xs font-bold text-white">Choose</span>
        </div>
      </div>
    </div>
  );
}

function ChoicesPicture() {
  return (
    <div className="space-y-2">
      {[["Choose your main", "Pick 1 from 3 items"], ["Any drink", "Pick 1 from Drinks"], ["Add-ons", "Pick up to 2 from 2 items"]].map(([name, rule], i) => (
        <div key={name} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-2.5 shadow-card">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-extrabold text-brand-600">{i + 1}</span>
          <span className="min-w-0"><span className="block text-sm font-bold">{name}</span><span className="block text-xs text-mute">{rule}</span></span>
        </div>
      ))}
    </div>
  );
}

function PricesPicture() {
  return (
    <div className="divide-y divide-line rounded-2xl bg-white shadow-card">
      {[["Nasi Lemak Ayam", ""], ["Mee Goreng Mamak", ""], ["Chicken Chop", "+RM 4.00"]].map(([name, extra]) => (
        <div key={name} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="font-semibold">{name}</span>
          <span className={`shrink-0 font-bold ${extra ? "text-brand-600" : "text-emerald-700"}`}>{extra || "Included"}</span>
        </div>
      ))}
    </div>
  );
}

function OrderPicture() {
  return (
    <div className="rounded-2xl bg-white p-4 text-sm shadow-card">
      <div className="flex gap-2">
        <span className="w-7 font-extrabold text-brand-600">1x</span>
        <span className="flex-1">
          <span className="font-semibold">Lepak Set</span>
          {["Chicken Chop", "Teh Tarik", "Telur Mata"].map((name) => <span key={name} className="mt-1 flex items-center gap-1.5 text-stone-600"><Check size={13} className="text-emerald-600" /> 1x {name}</span>)}
        </span>
        <span className="text-mute">RM 21.40</span>
      </div>
    </div>
  );
}
