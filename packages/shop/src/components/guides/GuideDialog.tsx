"use client";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { markSeen, type Guide } from "./guide";

/** The window every feature guide uses. `onAction` runs from the last step. */
export function GuideDialog({ guide, onClose, onAction }: { guide: Guide; onClose: () => void; onAction: () => void }) {
  const [step, setStep] = useState(0);
  const { title, body, Picture } = guide.steps[step]!;
  const last = step === guide.steps.length - 1;

  // Opening it counts as seen, so a reload does not bring it back.
  useEffect(() => markSeen(guide), [guide]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 animate-fade sm:items-center sm:p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="guide-title" className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-float animate-sheet sm:max-w-md sm:rounded-3xl" onMouseDown={(e) => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close guide" className="absolute top-3 right-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-white shadow-card hover:bg-stone-50"><X size={18} /></button>
        <div className="overflow-y-auto">
          <div aria-hidden className="grid h-64 place-items-center bg-brand-50 px-8">
            <div key={step} className="w-full max-w-64 animate-fade"><Picture /></div>
          </div>
          <div className="px-6 pt-5" aria-live="polite">
            <p className="text-xs font-bold text-mute">{step + 1} of {guide.steps.length}</p>
            <h2 id="guide-title" className="mt-1 text-xl font-extrabold tracking-tight">{title}</h2>
            <p className="mt-1.5 min-h-[4.5rem] text-sm leading-relaxed text-stone-600">{body}</p>
          </div>
        </div>
        <div className="flex gap-2 px-6 pt-3 pb-[max(env(safe-area-inset-bottom),1.25rem)]">
          <button onClick={step ? () => setStep(step - 1) : onClose} className="btn-ghost flex-1">{step ? "Back" : "Not now"}</button>
          <button autoFocus onClick={last ? onAction : () => setStep(step + 1)} className="btn-primary flex-1">{last ? guide.action.label : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
