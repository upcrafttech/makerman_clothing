import { createServerFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";

/**
 * Server-only lookup of the origin the visitor (or link-preview crawler) used to reach the site,
 * honouring the proxy's forwarded host and protocol headers (Netlify, custom domains).
 */
const getRequestOrigin = createServerFn({ method: "GET" }).handler(async () => {
  return getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin;
});

/**
 * Returns the public origin of the storefront, e.g. "https://makerman.in", without a trailing slash.
 * Uses VITE_SITE_URL when set, then the browser's own origin, then the origin of the incoming request
 * (server-side rendering). Needed because link-preview images must be absolute URLs.
 */
export async function resolveSiteOrigin(): Promise<string> {
  const configuredOrigin = import.meta.env.VITE_SITE_URL?.trim();
  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return getRequestOrigin();
}
