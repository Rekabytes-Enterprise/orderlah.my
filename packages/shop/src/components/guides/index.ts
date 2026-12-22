import { bundlesGuide } from "./bundles";
import type { Guide } from "./guide";

/**
 * Feature guides that open by themselves once per device, in this order and
 * one per visit. To add one, write `guides/<feature>.tsx` like bundles.tsx
 * and list it here. Drop a guide once the feature is no longer new.
 */
export const GUIDES: Guide[] = [bundlesGuide];
