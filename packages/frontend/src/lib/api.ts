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
