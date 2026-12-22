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

export type ShopDetail = Shop & { categories: Category[]; products: Product[] };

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

export type Overview = {
  todayOrders: number;
  todayRevenue: number;
  activeOrders: number;
  pendingOrders: number;
  productCount: number;
  shopCount: number;
  week: { day: string; revenue: number; orders: number }[];
  topProducts: { name: string; qty: number; revenue: number }[];
  recentOrders: Order[];
};

export type Voucher = {
  id: number;
  shopId: number;
  shopName: string;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  cap: number | null;
  minSpend: number;
  maxUses: number | null;
  used: number;
  perCustomerOnce: boolean;
  validFrom: number | null;
  validTo: number | null;
  isActive: boolean;
  createdAt: number;
};

export type VoucherDraft = {
  shopId: number;
  code: string;
  kind: "percent" | "fixed";
  value: string;
  cap: string;
  minSpend: string;
  maxUses: string;
  perCustomerOnce: boolean;
  validTo: string;
  isActive: boolean;
};
