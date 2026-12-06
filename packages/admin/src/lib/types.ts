export type OrderStatus = "pending" | "preparing" | "ready" | "completed" | "cancelled";

export type AdminOrder = {
  id: string;
  code: string;
  shopId: number;
  shopName: string;
  customerName: string;
  customerPhone: string;
  type: "pickup" | "dine_in" | "delivery";
  pointsUsed: number;
  pointsDiscount: number;
  payable: number;
  subtotal: number;
  total: number;
  status: OrderStatus;
  paymentStatus: "unpaid" | "paid";
  createdAt: number;
  items: { id: number; name: string; qty: number; price: number }[];
};

export type AdminTotals = {
  shops: number;
  sellers: number;
  customers: number;
  products: number;
  orders: number;
  activeOrders: number;
  cancelledOrders: number;
  revenueToday: number;
  revenueAll: number;
  pointsOutstanding: number;
  pointsIssued: number;
  pointsRedeemed: number;
};

export type AdminOverview = {
  totals: AdminTotals;
  week: { day: string; revenue: number; orders: number }[];
  byStatus: { status: OrderStatus; count: number }[];
  topShops: { id: number; slug: string; name: string; orders: number; revenue: number }[];
  recentOrders: AdminOrder[];
};

export type AdminShop = {
  id: number;
  slug: string;
  name: string;
  isOpen: boolean;
  sellerName: string | null;
  sellerEmail: string | null;
  productCount: number;
  orderCount: number;
  revenue: number;
  createdAt: number;
};

export type AdminProduct = {
  id: number;
  shopId: number;
  shopName: string;
  categoryId: number | null;
  categoryName: string | null;
  name: string;
  price: number;
  isAvailable: boolean;
  isFeatured: boolean;
  createdAt: number;
};

export type AdminCustomer = {
  id: number;
  name: string;
  email: string | null;
  pointsBalance: number;
  orders: number;
  spent: number;
  createdAt: number;
};
