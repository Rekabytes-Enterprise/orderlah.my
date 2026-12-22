import type { ComponentType } from "react";

export type GuideStep = { title: string; body: string; Picture: ComponentType };

/**
 * - "show": open it now.
 * - "later": not yet, ask again on the next page.
 * - "skip": this seller already uses the feature, never show it.
 */
export type GuideCheck = "show" | "later" | "skip";

export type Guide = {
  /** Remembered on the device, so never change it once released. */
  id: string;
  steps: GuideStep[];
  /** Button on the last step. */
  action: { label: string; href: string };
  check: () => Promise<GuideCheck>;
};

const key = (guide: Guide) => `orderlah.guide.${guide.id}`;

export function isSeen(guide: Guide): boolean {
  try {
    return localStorage.getItem(key(guide)) !== null;
  } catch {
    // Without storage it would come back on every page.
    return true;
  }
}

export function markSeen(guide: Guide) {
  try {
    localStorage.setItem(key(guide), "seen");
  } catch {}
}
