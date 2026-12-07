/**
 * Anonymous website visitor tracking (Upcraft visitor tracking plan, ADR-0005).
 *
 * Counts how many people have the store open right now and how many visited today, so the store owner can see it in
 * the Upcraft admin panel. It sends three kinds of events to `POST /storefront/visits`:
 *  - PAGEVIEW  when the store is opened and when the visitor moves to another page,
 *  - HEARTBEAT every 30 seconds while the tab is visible and the visitor is active (keeps "online now" correct),
 *  - LEAVE     when the tab is closed (so the visitor drops out of "online now" at once).
 *
 * Privacy: the only things sent are the store id, a random anonymous browser id, a random visit id, the event type and
 * the page path without query string or hash. No IP address, user agent, referrer, name, email or phone is read.
 * Nothing is sent when the browser signals Global Privacy Control, when the owner opted out with `?upc_notrack=1`,
 * or when tracking is switched off for the build.
 *
 * This file has no framework imports so it can be unit tested with Node's test runner.
 * It never throws: a tracking problem must never affect the store.
 */

/** Event types understood by the server. */
export type VisitEventType = "PAGEVIEW" | "HEARTBEAT" | "LEAVE";

/** The slice of the Storage API the tracker needs (localStorage in the browser). */
export interface TrackerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Handler of a browser event. `persisted` is only set on `pageshow` (true when restored from the back/forward cache). */
export type TrackerEventHandler = (event: { persisted?: boolean }) => void;

/** Everything the tracker needs from the browser, so tests can replace it. */
export interface VisitorTrackerEnvironment {
  /** localStorage, or null when it is unavailable (private mode, blocked): ids then live in memory only. */
  storage: TrackerStorage | null;
  /** Current time in epoch milliseconds. */
  now(): number;
  /** A random UUID (version 4), or null when the browser has no secure random source. */
  randomUuid(): string | null;
  /** The query string of the current page, for example "?upc_notrack=1". */
  getSearch(): string;
  /** True when the browser sends Global Privacy Control (`navigator.globalPrivacyControl`). */
  isPrivacySignalOn(): boolean;
  /** True while the tab is visible. */
  isTabVisible(): boolean;
  /** Sends an event in the background (fetch with keepalive); must not throw. */
  send(url: string, body: string): void;
  /** Sends an event while the page is closing (sendBeacon); returns false when the browser refused it. */
  sendOnExit(url: string, body: string): boolean;
  /** Runs the callback every `milliseconds`; returns a function that stops it. */
  every(milliseconds: number, callback: () => void): () => void;
  /** Registers a handler for a browser event; returns a function that removes it. */
  listen(
    target: "document" | "window",
    eventName: string,
    handler: TrackerEventHandler,
  ): () => void;
}

/** Settings of one tracker. */
export interface VisitorTrackerOptions {
  /** Business (store) uuid sent with every event. */
  businessId: string;
  /** Full URL of `POST /storefront/visits`. */
  endpointUrl: string;
  /** The browser (or a test double). */
  environment: VisitorTrackerEnvironment;
  /** Time between heartbeats; the server counts a visitor as online for 60 seconds, so keep this at or below 30 s. */
  heartbeatIntervalMs?: number;
  /** A new visit starts after this long without activity (industry default 30 minutes). */
  sessionIdleMs?: number;
  /** Heartbeats pause when the visitor has not touched the page for this long (a forgotten open tab). */
  inactivityPauseMs?: number;
  /** The same page is not counted twice within this window (React strict mode, double route events). */
  duplicatePageViewWindowMs?: number;
}

/** What a started tracker offers. */
export interface VisitorTracker {
  /** Starts tracking and counts the page the visitor landed on. Does nothing when tracking is off for this visitor. */
  start(initialPathname: string): void;
  /** Counts a page opened inside the single-page app (call it when the path changed). */
  trackPageView(pathname: string): void;
  /** Stops all timers and listeners; sends nothing. */
  stop(): void;
}

export const VISITOR_ID_STORAGE_KEY = "upc_vid";
export const SESSION_STORAGE_KEY = "upc_session";
export const OPT_OUT_STORAGE_KEY = "upc_notrack";
export const OPT_OUT_QUERY_PARAM = "upc_notrack";

const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
const DEFAULT_SESSION_IDLE_MS = 30 * 60_000;
const DEFAULT_INACTIVITY_PAUSE_MS = 5 * 60_000;
const DEFAULT_DUPLICATE_PAGE_VIEW_WINDOW_MS = 1_500;
const MAX_PATH_LENGTH = 256;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Browser events that show a person is really there, as opposed to a tab left open. */
const ACTIVITY_EVENTS: ReadonlyArray<{ target: "document" | "window"; name: string }> = [
  { target: "window", name: "pointerdown" },
  { target: "window", name: "pointermove" },
  { target: "window", name: "keydown" },
  { target: "window", name: "scroll" },
  { target: "window", name: "touchstart" },
  { target: "window", name: "wheel" },
];

/** True when the value looks like a UUID. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Keeps only the path: no query string, no hash, at most 256 characters, always starting with a slash. */
export function sanitizePath(rawPath: string): string {
  const withoutQuery = (rawPath || "/").split(/[?#]/, 1)[0] || "/";
  const withLeadingSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  return withLeadingSlash.slice(0, MAX_PATH_LENGTH);
}

/**
 * Reads the owner opt-out switch from the page address: `?upc_notrack=1` turns tracking off in this browser for good,
 * `?upc_notrack=0` turns it back on. Returns true when this browser is opted out afterwards.
 */
export function applyOptOutFromQuery(search: string, storage: TrackerStorage | null): boolean {
  try {
    const requestedValue = new URLSearchParams(search).get(OPT_OUT_QUERY_PARAM);
    if (storage && requestedValue === "1") {
      storage.setItem(OPT_OUT_STORAGE_KEY, "1");
    } else if (storage && requestedValue === "0") {
      storage.removeItem(OPT_OUT_STORAGE_KEY);
    }
    if (requestedValue === "1") {
      return true;
    }
    return storage?.getItem(OPT_OUT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Creates a tracker. Nothing happens until `start()` is called, and nothing at all happens (no timers, no listeners,
 * no network) when this visitor must not be tracked.
 */
export function createVisitorTracker(options: VisitorTrackerOptions): VisitorTracker {
  const {
    businessId,
    endpointUrl,
    environment,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
    sessionIdleMs = DEFAULT_SESSION_IDLE_MS,
    inactivityPauseMs = DEFAULT_INACTIVITY_PAUSE_MS,
    duplicatePageViewWindowMs = DEFAULT_DUPLICATE_PAGE_VIEW_WINDOW_MS,
  } = options;

  let isRunning = false;
  let currentPath = "/";
  let lastActivityAt = 0;
  let isPausedForInactivity = false;
  let lastPageView: { path: string; at: number } | null = null;
  // Used when storage is unavailable, so one page lifetime still has stable ids.
  let memoryVisitorId: string | null = null;
  let memorySession: { id: string; last: number } | null = null;
  const stopFunctions: Array<() => void> = [];

  /** Returns the stored visitor id, creating and saving one the first time. Null when no random source exists. */
  function resolveVisitorId(): string | null {
    try {
      const storedId = environment.storage?.getItem(VISITOR_ID_STORAGE_KEY) ?? null;
      if (isUuid(storedId)) {
        return storedId;
      }
    } catch {
      // storage blocked: fall through to the in-memory id
    }
    if (isUuid(memoryVisitorId)) {
      return memoryVisitorId;
    }
    const newId = environment.randomUuid();
    if (!isUuid(newId)) {
      return null;
    }
    memoryVisitorId = newId;
    try {
      environment.storage?.setItem(VISITOR_ID_STORAGE_KEY, newId);
    } catch {
      // keep the in-memory id
    }
    return newId;
  }

  /** Reads the saved visit (shared by all tabs through storage), falling back to the in-memory copy. */
  function readSavedSession(): { id: string; last: number } | null {
    try {
      const raw = environment.storage?.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: unknown; last?: unknown };
        if (isUuid(parsed.id) && typeof parsed.last === "number") {
          return { id: parsed.id, last: parsed.last };
        }
      }
    } catch {
      // damaged or blocked storage: use the in-memory visit
    }
    return memorySession;
  }

  /**
   * Returns the id of the current visit and marks it active now. A new visit starts when there is none or the last
   * activity was more than `sessionIdleMs` ago. With `renew` false (the leave event) the saved visit is only read:
   * leaving must never start a new visit or extend the old one.
   */
  function resolveSessionId(now: number, renew: boolean): string | null {
    const savedSession = readSavedSession();
    if (!renew) {
      return savedSession ? savedSession.id : null;
    }
    const sessionId =
      savedSession && now - savedSession.last <= sessionIdleMs
        ? savedSession.id
        : environment.randomUuid();
    if (!isUuid(sessionId)) {
      return null;
    }
    memorySession = { id: sessionId, last: now };
    try {
      environment.storage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(memorySession));
    } catch {
      // keep the in-memory visit
    }
    return sessionId;
  }

  /** Builds and sends one event. Silent on every failure. */
  function emit(eventType: VisitEventType): void {
    if (!isRunning) {
      return;
    }
    try {
      const now = environment.now();
      const visitorId = resolveVisitorId();
      const sessionId = resolveSessionId(now, eventType !== "LEAVE");
      if (!visitorId || !sessionId) {
        return;
      }
      const body = JSON.stringify({
        businessId,
        visitorId,
        sessionId,
        type: eventType,
        path: currentPath,
      });
      if (eventType === "LEAVE") {
        if (!environment.sendOnExit(endpointUrl, body)) {
          environment.send(endpointUrl, body);
        }
        return;
      }
      environment.send(endpointUrl, body);
    } catch {
      // tracking must never affect the store
    }
  }

  /** Records that the visitor touched the page; wakes the heartbeat up again after an inactivity pause. */
  function onActivity(): void {
    lastActivityAt = environment.now();
    if (isPausedForInactivity) {
      isPausedForInactivity = false;
      if (environment.isTabVisible()) {
        emit("HEARTBEAT");
      }
    }
  }

  /** The 30 second timer: heartbeat only when the tab is visible and the visitor has been active recently. */
  function onHeartbeatTimer(): void {
    if (!environment.isTabVisible()) {
      return;
    }
    if (environment.now() - lastActivityAt > inactivityPauseMs) {
      isPausedForInactivity = true;
      return;
    }
    emit("HEARTBEAT");
  }

  function trackPageView(pathname: string): void {
    if (!isRunning) {
      return;
    }
    const path = sanitizePath(pathname);
    const now = environment.now();
    if (
      lastPageView &&
      lastPageView.path === path &&
      now - lastPageView.at < duplicatePageViewWindowMs
    ) {
      return;
    }
    lastPageView = { path, at: now };
    currentPath = path;
    lastActivityAt = now;
    isPausedForInactivity = false;
    emit("PAGEVIEW");
  }

  /** Starts tracking and counts the page the visitor landed on. Does nothing when this visitor must not be tracked. */
  function start(initialPathname: string): void {
    if (isRunning) {
      return;
    }
    try {
      const isOptedOut = applyOptOutFromQuery(environment.getSearch(), environment.storage);
      if (isOptedOut || environment.isPrivacySignalOn() || !businessId || !isUuid(businessId)) {
        return;
      }
      isRunning = true;
      lastActivityAt = environment.now();
      stopFunctions.push(environment.every(heartbeatIntervalMs, onHeartbeatTimer));
      stopFunctions.push(
        environment.listen("document", "visibilitychange", () => {
          // Coming back to the tab: show up as online immediately instead of waiting for the next timer tick.
          if (environment.isTabVisible()) {
            lastActivityAt = environment.now();
            isPausedForInactivity = false;
            emit("HEARTBEAT");
          }
        }),
      );
      stopFunctions.push(environment.listen("window", "pagehide", () => emit("LEAVE")));
      // A page restored from the back/forward cache never reloads, so it must announce itself again.
      stopFunctions.push(
        environment.listen("window", "pageshow", (event) => {
          if (event.persisted === true) {
            emit("HEARTBEAT");
          }
        }),
      );
      for (const activityEvent of ACTIVITY_EVENTS) {
        stopFunctions.push(
          environment.listen(activityEvent.target, activityEvent.name, onActivity),
        );
      }
      trackPageView(initialPathname);
    } catch {
      stop();
    }
  }

  function stop(): void {
    isRunning = false;
    for (const stopFunction of stopFunctions.splice(0)) {
      try {
        stopFunction();
      } catch {
        // ignore
      }
    }
  }

  return { start, trackPageView, stop };
}

/**
 * Connects the tracker to the real browser. Returns null when there is no browser (server-side rendering) or when the
 * browser lacks what is needed (fetch or a secure random source).
 */
export function createBrowserEnvironment(): VisitorTrackerEnvironment | null {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof fetch !== "function"
  ) {
    return null;
  }
  const cryptoSource: Crypto | undefined = window.crypto;
  if (!cryptoSource || typeof cryptoSource.getRandomValues !== "function") {
    return null;
  }

  let storage: TrackerStorage | null = null;
  try {
    // Touching localStorage can throw (blocked cookies, some in-app browsers), so probe it once.
    window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    storage = window.localStorage;
  } catch {
    storage = null;
  }

  return {
    storage,
    now: () => Date.now(),
    randomUuid: () => {
      if (typeof cryptoSource.randomUUID === "function") {
        return cryptoSource.randomUUID();
      }
      // randomUUID needs a secure context; build a version 4 UUID from random bytes otherwise.
      const bytes = cryptoSource.getRandomValues(new Uint8Array(16));
      bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
    getSearch: () => window.location.search,
    isPrivacySignalOn: () =>
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true,
    isTabVisible: () => document.visibilityState === "visible",
    send: (url, body) => {
      // text/plain keeps this a "simple" cross-origin request: no preflight, so one event is one request.
      fetch(url, {
        method: "POST",
        body,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        keepalive: true,
        credentials: "omit",
        mode: "cors",
      }).catch(() => undefined);
    },
    sendOnExit: (url, body) => {
      if (typeof navigator.sendBeacon !== "function") {
        return false;
      }
      return navigator.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }));
    },
    every: (milliseconds, callback) => {
      const timerId = window.setInterval(callback, milliseconds);
      return () => window.clearInterval(timerId);
    },
    listen: (target, eventName, handler) => {
      const eventTarget: Document | Window = target === "document" ? document : window;
      const listener = handler as EventListener;
      eventTarget.addEventListener(eventName, listener, { passive: true });
      return () => eventTarget.removeEventListener(eventName, listener);
    },
  };
}
