export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/v1/shop" + path, { cache: "no-store", credentials: "include", ...init });
  } catch {
    throw new ApiError(0, "Cannot reach the shop service. Check your connection and try again.");
  }
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
  }
  if (response.status === 204) return null as T;
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const message = value?.error?.message;
    throw new ApiError(response.status, typeof message === "string" ? message : "The request failed.");
  }
  return value as T;
}

export function shopApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  return send<T>(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function uploadImage(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError(413, "Image must be 5 MB or smaller");
  const form = new FormData();
  form.append("file", file);
  const result = await send<{ url: string }>("/uploads", { method: "POST", body: form });
  return result.url;
}

/** Delivery-proof photo: always stored on the private uploads volume. */
export async function uploadPhoto(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError(413, "Photo must be 5 MB or smaller");
  const form = new FormData();
  form.append("file", file);
  const result = await send<{ url: string }>("/photos", { method: "POST", body: form });
  return result.url;
}
