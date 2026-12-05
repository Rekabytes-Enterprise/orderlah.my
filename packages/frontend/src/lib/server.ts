import "server-only";
import type { Loyalty, Order, Product, Shop, ShopDetail } from "./types";

export function backendOrigin(): string {
  const raw = process.env.BACKEND_URL?.trim();
  if (!raw) throw new Error("BACKEND_URL is not set.");
  const value = new URL(raw);
  if (!["http:", "https:"].includes(value.protocol)) throw new Error("BACKEND_URL must be an HTTP(S) origin.");
  return value.origin;
}

async function get<T>(path: string, token = ""): Promise<T | null> {
  try {
    const response = await fetch(backendOrigin() + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Backend answered ${response.status}`);
    return (await response.json()) as T;
  } catch (error) {
    console.error("backend request failed", path, error);
    throw new Error("We could not reach the cafe service. Please try again.");
  }
}

export const getShops = (q = "", district = "") =>
  get<Shop[]>(`/v1/shops?q=${encodeURIComponent(q)}&district=${encodeURIComponent(district)}`).then((v) => v ?? []);
export const getDistricts = () => get<string[]>("/v1/districts").then((v) => v ?? []);
export const getShop = (slug: string) => get<ShopDetail>(`/v1/shops/${encodeURIComponent(slug)}`);
export const getProducts = (params: { q?: string; featured?: boolean; limit?: number }) =>
  get<Product[]>(
    `/v1/products?q=${encodeURIComponent(params.q ?? "")}&featured=${params.featured ? 1 : 0}&limit=${params.limit ?? 40}`,
  ).then((v) => v ?? []);

/// Signed-in customer's order history, straight from the backend.
export async function getMyOrders(token: string): Promise<Order[]> {
  if (!token) return [];
  const value = await get<Order[]>("/v1/orders", token);
  return value ?? [];
}

/// Profile, cashback balance and ledger for the signed-in customer.
export async function getLoyalty(token: string): Promise<Loyalty | null> {
  if (!token) return null;
  return await get<Loyalty>("/v1/loyalty?limit=30", token);
}
export async function getOrders(ids: string[]): Promise<Order[]> {
  if (!ids.length) return [];
  const value = await get<Order[]>(`/v1/orders?ids=${ids.map(encodeURIComponent).join(",")}`);
  return value ?? [];
}
export const getOrder = (id: string) => get<Order>(`/v1/orders/${encodeURIComponent(id)}`);
