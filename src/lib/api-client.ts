const isBrowser = typeof window !== "undefined";
const envApiUrl = import.meta.env.VITE_API_BASE_URL;
const BASE_URL =
  envApiUrl && envApiUrl.trim() !== ""
    ? envApiUrl.trim()
    : isBrowser
      ? "/api"
      : "https://dashboard.upcraft.tech/api";
/** Base URL of the backend API, shared with the visitor tracker so both talk to the same host. */
export const API_BASE_URL = BASE_URL;
export const BUSINESS_ID =
  import.meta.env.VITE_BUSINESS_ID ||
  "1a6176f2-7f3b-41f3-92ab-514885680a2a";

/**
 * Error thrown by apiFetch for a non-2xx response.
 * Extends Error (so existing `err instanceof Error` handlers keep working) and adds the HTTP status,
 * so callers can react to a specific outcome, e.g. 404 "no account" versus 403 "account blocked".
 */
export class ApiError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus: number) {
    super(message);
    this.name = "ApiError";
    this.httpStatus = httpStatus;
  }
}

/**
 * Calls the backend API with the store's business id (and the bearer token when given).
 * Returns the parsed JSON (or text) body. Throws ApiError carrying the HTTP status on a non-2xx response.
 */
export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, ...rest } = options;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Business-Id": BUSINESS_ID,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((rest.headers as Record<string, string> | undefined) ?? {}),
  };

  const url = path.startsWith("http") ? path : `${BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const res = await fetch(url, {
    ...rest,
    headers,
  });

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const contentType = res.headers.get("content-type");
  const isJson = contentType && contentType.includes("application/json");
  const data = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    if ((res.status === 401 || res.status === 403) && token) {
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem("makerman.auth");
        } catch {}
      }
    }
    const errorMsg =
      (typeof data === "object" && data !== null && "message" in data
        ? (data as { message: string }).message
        : null) ||
      (typeof data === "string" && data.length > 0 ? data : `HTTP ${res.status}`);
    throw new ApiError(errorMsg, res.status);
  }

  return data as T;
}
