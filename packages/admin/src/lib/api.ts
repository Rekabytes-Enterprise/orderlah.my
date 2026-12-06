export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/v1/admin" + path, { cache: "no-store", credentials: "include", ...init });
  } catch {
    throw new ApiError(0, "Cannot reach the admin service. Check your connection and try again.");
  }
  if (response.status === 204) return null as T;
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const message = value?.error?.message;
    throw new ApiError(response.status, typeof message === "string" ? message : "The request failed.");
  }
  return value as T;
}

/** Browser-side call through this app's same-origin /api proxy. */
export function adminApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  return send<T>(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
