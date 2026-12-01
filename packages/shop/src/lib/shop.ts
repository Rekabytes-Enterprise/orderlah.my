import type { Shop } from "./types";

export type ShopDraft = Pick<Shop, "name" | "slug" | "tagline" | "description" | "logo" | "cover" | "address" | "phone" | "hours" | "prepTimeMin" | "isOpen" | "paymentQr">;

export function shopBody(s: ShopDraft) {
  return {
    name: s.name,
    slug: s.slug,
    tagline: s.tagline,
    description: s.description,
    logo: s.logo,
    cover: s.cover,
    address: s.address,
    phone: s.phone,
    hours: s.hours,
    prepTimeMin: s.prepTimeMin,
    isOpen: s.isOpen,
    paymentQr: s.paymentQr,
  };
}
