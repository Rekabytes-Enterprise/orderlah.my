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
  items: { id: number; productId: number | null; name: string; image: string | null; price: number; qty: number; note: string }[];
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
