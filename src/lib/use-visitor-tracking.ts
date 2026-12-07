import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";

import { API_BASE_URL, BUSINESS_ID } from "@/lib/api-client";
import {
  createBrowserEnvironment,
  createVisitorTracker,
  type VisitorTracker,
} from "@/lib/visitor-tracker";

/**
 * The one tracker of this page. It lives as long as the page, so React re-running the effect (strict mode in dev,
 * a remounted root) restarts the same tracker and its "same page twice within 1.5 s" guard still works.
 */
let pageVisitorTracker: VisitorTracker | null = null;

/**
 * Decides whether visitor tracking runs: production builds track by default, dev builds only when
 * `VITE_VISITOR_TRACKING_ENABLED` is "true", and "false" always turns it off.
 */
function isVisitorTrackingEnabled(): boolean {
  const configuredValue = import.meta.env.VITE_VISITOR_TRACKING_ENABLED?.trim().toLowerCase();
  if (configuredValue === "false") return false;
  if (configuredValue === "true") return true;
  return !import.meta.env.DEV;
}

/** Returns the page's tracker, creating it on first use. Null when this browser cannot be tracked. */
function getPageVisitorTracker(): VisitorTracker | null {
  if (pageVisitorTracker) return pageVisitorTracker;
  const environment = createBrowserEnvironment();
  if (!environment) return null;
  pageVisitorTracker = createVisitorTracker({
    businessId: BUSINESS_ID,
    endpointUrl: `${API_BASE_URL}/storefront/visits`,
    environment,
  });
  return pageVisitorTracker;
}

/**
 * Counts this visitor for the store's admin panel (visitors today, online now).
 * Runs in the browser only (effects never run during server rendering), needs no login,
 * and counts every client-side page change after the first page.
 */
export function useVisitorTracking(): void {
  const router = useRouter();

  useEffect(() => {
    if (!isVisitorTrackingEnabled()) return undefined;

    const tracker = getPageVisitorTracker();
    if (!tracker) return undefined;
    tracker.start(window.location.pathname);

    const unsubscribeFromRouter = router.subscribe("onResolved", (event) => {
      if (event.pathChanged) tracker.trackPageView(event.toLocation.pathname);
    });

    return () => {
      unsubscribeFromRouter();
      tracker.stop();
    };
  }, [router]);
}
