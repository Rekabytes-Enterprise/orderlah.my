export type Shop = {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  logo: string | null;
  cover: string | null;
  address: string;
  district: string;
  wazeUrl: string | null;
  phone: string;
  hours: string;
  prepTimeMin: number;
  rating: number;
  isOpen: boolean;
  paymentQr: string | null;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsDineIn: boolean;
  productCount: number | null;
};

export type Category = { id: number; shopId: number; name: string; sort: number };

export type Product = {
  id: number;
  shopId: number;
  shopName: string;
  shopSlug: string;
  categoryId: number | null;
  categoryName: string | null;
  name: string;
  description: string;
  price: number;
  image: string | null;
  isAvailable: boolean;
  isFeatured: boolean;
};

/** One line of a bundle, such as "Choose your main". */
export type BundleChoice = {
  id: number;
  name: string;
  /** "items": only the listed ones. "categories": anything from them. */
  mode: "items" | "categories";
  items: { productId: number; extra: number }[];
  categoryIds: number[];
  wholeMenu: boolean;
  /** Menu price in sen covered by the bundle; null includes everything. */
  includedUpTo: number | null;
  max: number;
  /** Required choices need exactly `max` picks, others at most `max`. */
  required: boolean;
};

export type Bundle = {
  id: number;
  shopId: number;
  shopName: string;
  name: string;
  description: string;
  price: number;
  image: string | null;
  isAvailable: boolean;
  choices: BundleChoice[];
};

/** Picked for one bundle; `extra` is in sen for the whole pick. */
export type BundlePick = { choiceId: number; productId: number; name: string; qty: number; extra: number };

export type VoucherOffer = {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  cap: number | null;
  minSpend: number;
  validTo: number | null;
};

export type ShopDetail = Shop & { categories: Category[]; products: Product[]; bundles: Bundle[]; vouchers: VoucherOffer[] };

export type OrderStatus = "pending" | "preparing" | "ready" | "completed" | "cancelled";

export type Order = {
  id: string;
  code: string;
  shopId: number;
  shopName: string;
  shopSlug: string;
  shopLogo: string | null;
  shopAddress: string;
  prepTimeMin: number;
  customerName: string;
  customerPhone: string;
  type: "pickup" | "dine_in" | "delivery";
  tableNo: string | null;
  deliveryAddress: string | null;
  paymentProof: string | null;
  deliveryPhotos: string[];
  voucherCode: string | null;
  voucherDiscount: number;
  paymentSubmittedAt: number | null;
  pointsUsed: number;
  pointsDiscount: number;
  pointsEarned: number;
  payable: number;
  note: string;
  subtotal: number;
  total: number;
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: "unpaid" | "paid";
  createdAt: number;
  updatedAt: number;
  items: { id: number; productId: number | null; name: string; image: string | null; price: number; qty: number; note: string; bundleId: number | null; picks: BundlePick[] }[];
};

export type LoyaltyEntry = {
  delta: number;
  reason: "earned" | "redeemed" | "reversed";
  orderCode: string | null;
  createdAt: number;
};

export type Loyalty = {
  name: string;
  email: string | null;
  balance: number;
  valueSen: number;
  history: LoyaltyEntry[];
};
