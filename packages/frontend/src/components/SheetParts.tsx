"use client";
import { useEffect } from "react";
import { Minus, Plus } from "lucide-react";

/** Closes on Escape and stops the page behind from scrolling. */
export function useSheet(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);
}

export function QtyBox({ qty, onChange }: { qty: number; onChange: (qty: number) => void }) {
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-stone-100 p-1">
      <button onClick={() => onChange(Math.max(1, qty - 1))} disabled={qty <= 1} aria-label="Fewer" className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-sm disabled:opacity-40">
        <Minus size={17} />
      </button>
      <span className="w-8 text-center font-extrabold">{qty}</span>
      <button onClick={() => onChange(Math.min(50, qty + 1))} aria-label="More" className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-sm">
        <Plus size={17} />
      </button>
    </div>
  );
}

export function NoteField({ note, onChange }: { note: string; onChange: (note: string) => void }) {
  return (
    <label className="mt-6 block">
      <span className="flex items-baseline justify-between">
        <span className="font-bold">Note to the cafe</span>
        <span className="text-xs text-mute">Optional</span>
      </span>
      <textarea value={note} onChange={(e) => onChange(e.target.value.slice(0, 200))} rows={2} placeholder="e.g. Oat milk, less sugar, extra hot" className="input mt-2 resize-none" />
    </label>
  );
}

export function NewBasketNote({ otherShop }: { otherShop: string }) {
  return (
    <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 animate-fade">
      <p className="font-bold">Start a new basket?</p>
      <p className="mt-1">Your basket has items from {otherShop}. Adding this will clear them.</p>
    </div>
  );
}
