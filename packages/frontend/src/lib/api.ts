export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Browser-side call through this app's same-origin /api proxy. */
export async function api<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api" + path, {
      method: init?.method ?? "GET",
      cache: "no-store",
      signal: init?.signal,
      headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const message = value?.error?.message;
    throw new ApiError(response.status, typeof message === "string" ? message : "Something went wrong. Please try again.");
  }
  return value as T;
}

/** Attaches a payment receipt (PNG/JPG/WebP/GIF/PDF) and returns its path. */
export async function uploadReceipt(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError(413, "Receipt must be 5 MB or smaller");
  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch("/api/v1/receipts", { method: "POST", body: form, cache: "no-store" });
  } catch {
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const value = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(response.status, value?.error?.message ?? "Could not upload the receipt.");
  return value.url as string;
}
