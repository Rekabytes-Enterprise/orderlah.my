export function Logo({ light = false, suffix }: { light?: boolean; suffix?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand-500 text-white shadow-[0_4px_12px_-4px_rgb(249_98_43/0.7)]">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8Z" />
          <path d="M16 9.5h1.5a2.5 2.5 0 0 1 0 5H16" />
          <path d="M8.5 3.5c0 1 .8 1.3.8 2.3M12 3.5c0 1 .8 1.3.8 2.3" />
        </svg>
      </span>
      <span className={`text-lg font-extrabold tracking-tight ${light ? "text-white" : "text-ink"}`}>orderlah<span className="text-brand-500">.my</span>{suffix && <span className="ml-1.5 rounded-md bg-brand-50 px-1.5 py-0.5 align-middle text-[11px] font-bold tracking-wide text-brand-600 uppercase">{suffix}</span>}</span>
    </span>
  );
}
