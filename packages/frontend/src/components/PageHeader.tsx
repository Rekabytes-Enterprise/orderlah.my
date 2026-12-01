"use client";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

export function PageHeader({ title, subtitle, back }: { title: string; subtitle?: string; back?: string }) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:top-16">
      <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 px-3">
        <button onClick={() => (back ? router.push(back) : router.back())} aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full hover:bg-stone-100">
          <ChevronLeft size={22} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[17px] leading-tight font-extrabold">{title}</h1>
          {subtitle && <p className="truncate text-xs text-mute">{subtitle}</p>}
        </div>
      </div>
    </header>
  );
}
