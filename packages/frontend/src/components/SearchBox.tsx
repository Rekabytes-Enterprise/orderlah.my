"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

const SUGGESTIONS = ["Latte", "Cold brew", "Matcha", "Croissant", "Pancakes", "Kopi"];

export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => setValue(initial), [initial]);

  function update(next: string) {
    setValue(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => router.replace(next.trim() ? `/search?q=${encodeURIComponent(next.trim())}` : "/search", { scroll: false }), 300);
  }

  return (
    <div>
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">Search</h1>
      <div className="relative">
        <Search size={19} className="absolute top-1/2 left-4 -translate-y-1/2 text-brand-500" />
        <input autoFocus={!initial} value={value} onChange={(e) => update(e.target.value)} placeholder="Cafes, drinks or pastries" className="input py-3.5 pr-11 pl-12 shadow-card" enterKeyHint="search" />
        {value && (
          <button onClick={() => update("")} aria-label="Clear" className="absolute top-1/2 right-3 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-stone-100">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => update(s)} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${value.toLowerCase() === s.toLowerCase() ? "bg-ink text-white" : "bg-white shadow-card hover:bg-stone-50"}`}>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
