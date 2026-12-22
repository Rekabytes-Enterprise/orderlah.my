"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { GUIDES } from ".";
import { isSeen, markSeen, type Guide } from "./guide";
import { GuideDialog } from "./GuideDialog";

/** Opens the first unseen guide that fits this seller, never over live orders. */
export function AutoGuide() {
  const pathname = usePathname();
  const router = useRouter();
  const [guide, setGuide] = useState<Guide | null>(null);
  // One guide per visit, however many are new.
  const shown = useRef(false);
  const close = useCallback(() => setGuide(null), []);

  useEffect(() => {
    if (pathname === "/orders" || shown.current) return;
    let stop = false;
    (async () => {
      for (const g of GUIDES) {
        if (isSeen(g)) continue;
        const result = await g.check().catch(() => "later" as const);
        if (stop) return;
        if (result === "skip") markSeen(g);
        if (result !== "show" || isSeen(g)) continue;
        shown.current = true;
        setGuide(g);
        return;
      }
    })();
    return () => { stop = true; };
  }, [pathname]);

  if (!guide) return null;
  return <GuideDialog guide={guide} onClose={close} onAction={() => { close(); router.push(guide.action.href); }} />;
}
