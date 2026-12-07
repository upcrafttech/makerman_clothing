import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OPT_OUT_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  VISITOR_ID_STORAGE_KEY,
  applyOptOutFromQuery,
  createVisitorTracker,
  isUuid,
  sanitizePath,
} from "./visitor-tracker.ts";
import type {
  TrackerEventHandler,
  TrackerStorage,
  VisitorTrackerEnvironment,
} from "./visitor-tracker.ts";

const BUSINESS_ID = "1a6176f2-7f3b-41f3-92ab-514885680a2a";
const ENDPOINT = "https://example.test/api/storefront/visits";
const MINUTE = 60_000;

interface SentBody {
  businessId: string;
  visitorId: string;
  sessionId: string;
  type: string;
  path: string;
}

interface SentEvent {
  via: "send" | "beacon";
  body: SentBody;
}

/** A fake browser: a manual clock, in-memory storage, recorded network calls and triggerable browser events. */
function createFakeBrowser(
  settings: {
    search?: string;
    privacySignal?: boolean;
    storageBlocked?: boolean;
    beaconAccepted?: boolean;
    initialStorage?: Record<string, string>;
  } = {},
) {
  const storageData = new Map<string, string>(Object.entries(settings.initialStorage ?? {}));
  const storage: TrackerStorage = {
    getItem(key) {
      if (settings.storageBlocked) throw new Error("blocked");
      return storageData.get(key) ?? null;
    },
    setItem(key, value) {
      if (settings.storageBlocked) throw new Error("blocked");
      storageData.set(key, value);
    },
    removeItem(key) {
      if (settings.storageBlocked) throw new Error("blocked");
      storageData.delete(key);
    },
  };

  let currentTime = 1_800_000_000_000;
  let tabVisible = true;
  let uuidCounter = 0;
  const sentEvents: SentEvent[] = [];
  const timers: Array<{ interval: number; callback: () => void; active: boolean }> = [];
  const handlers = new Map<string, Set<TrackerEventHandler>>();

  const environment: VisitorTrackerEnvironment = {
    storage: settings.storageBlocked ? null : storage,
    now: () => currentTime,
    randomUuid: () => {
      uuidCounter += 1;
      return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, "0")}`;
    },
    getSearch: () => settings.search ?? "",
    isPrivacySignalOn: () => settings.privacySignal === true,
    isTabVisible: () => tabVisible,
    send: (_url, body) => {
      sentEvents.push({ via: "send", body: JSON.parse(body) });
    },
    sendOnExit: (_url, body) => {
      if (settings.beaconAccepted === false) return false;
      sentEvents.push({ via: "beacon", body: JSON.parse(body) });
      return true;
    },
    every: (milliseconds, callback) => {
      const timer = { interval: milliseconds, callback, active: true };
      timers.push(timer);
      return () => {
        timer.active = false;
      };
    },
    listen: (target, eventName, handler) => {
      const key = `${target}:${eventName}`;
      if (!handlers.has(key)) handlers.set(key, new Set());
      handlers.get(key)!.add(handler);
      return () => {
        handlers.get(key)!.delete(handler);
      };
    },
  };

  return {
    environment,
    storageData,
    sentEvents,
    advance(milliseconds: number) {
      currentTime += milliseconds;
    },
    /** Moves the clock one heartbeat step at a time and fires every active timer once per step. */
    tick(steps = 1) {
      for (let step = 0; step < steps; step += 1) {
        currentTime += 30_000;
        for (const timer of timers) if (timer.active) timer.callback();
      }
    },
    setTabVisible(visible: boolean) {
      tabVisible = visible;
      this.emit("document", "visibilitychange");
    },
    emit(target: "document" | "window", eventName: string, event: { persisted?: boolean } = {}) {
      for (const handler of [...(handlers.get(`${target}:${eventName}`) ?? [])]) handler(event);
    },
    activeTimerCount: () => timers.filter((timer) => timer.active).length,
    activeHandlerCount: () => [...handlers.values()].reduce((total, set) => total + set.size, 0),
  };
}

function createTracker(browser: ReturnType<typeof createFakeBrowser>, businessId = BUSINESS_ID) {
  return createVisitorTracker({
    businessId,
    endpointUrl: ENDPOINT,
    environment: browser.environment,
  });
}

describe("sanitizePath", () => {
  it("drops the query string and the hash", () => {
    assert.equal(sanitizePath("/store?size=m&email=a@b.c#top"), "/store");
  });

  it("adds a leading slash and defaults to the home page", () => {
    assert.equal(sanitizePath("store"), "/store");
    assert.equal(sanitizePath(""), "/");
    assert.equal(sanitizePath("?only=query"), "/");
  });

  it("limits the path to 256 characters", () => {
    assert.equal(sanitizePath(`/${"a".repeat(500)}`).length, 256);
  });
});

describe("isUuid", () => {
  it("accepts uuids and rejects everything else", () => {
    assert.equal(isUuid(BUSINESS_ID), true);
    assert.equal(isUuid("not-a-uuid"), false);
    assert.equal(isUuid(undefined), false);
    assert.equal(isUuid(42), false);
  });
});

describe("applyOptOutFromQuery", () => {
  it("?upc_notrack=1 opts the browser out and remembers it", () => {
    const browser = createFakeBrowser();
    assert.equal(applyOptOutFromQuery("?upc_notrack=1", browser.environment.storage), true);
    assert.equal(browser.storageData.get(OPT_OUT_STORAGE_KEY), "1");
    // a later visit without the parameter is still opted out
    assert.equal(applyOptOutFromQuery("", browser.environment.storage), true);
  });

  it("?upc_notrack=0 turns tracking back on", () => {
    const browser = createFakeBrowser({ initialStorage: { [OPT_OUT_STORAGE_KEY]: "1" } });
    assert.equal(applyOptOutFromQuery("?upc_notrack=0", browser.environment.storage), false);
    assert.equal(browser.storageData.has(OPT_OUT_STORAGE_KEY), false);
  });

  it("still opts out for this page when storage is unavailable", () => {
    assert.equal(applyOptOutFromQuery("?upc_notrack=1", null), true);
    assert.equal(applyOptOutFromQuery("", null), false);
  });
});

describe("visitor tracker: counting visits", () => {
  it("sends one PAGEVIEW with the exact fields when started (AC-11)", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/store?utm_source=ad#x");

    assert.equal(browser.sentEvents.length, 1);
    const event = browser.sentEvents[0]!;
    assert.equal(event.via, "send");
    assert.deepEqual(Object.keys(event.body).sort(), [
      "businessId",
      "path",
      "sessionId",
      "type",
      "visitorId",
    ]);
    assert.equal(event.body.type, "PAGEVIEW");
    assert.equal(event.body.businessId, BUSINESS_ID);
    assert.equal(event.body.path, "/store");
    assert.equal(isUuid(event.body.visitorId), true);
    assert.equal(isUuid(event.body.sessionId), true);
  });

  it("sends one PAGEVIEW per route change and ignores a duplicate within 1.5 seconds (AC-11)", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    browser.advance(5_000);
    tracker.trackPageView("/store");
    tracker.trackPageView("/store");
    browser.advance(2_000);
    tracker.trackPageView("/store");

    const paths = browser.sentEvents.map((event) => event.body.path);
    assert.deepEqual(paths, ["/", "/store", "/store"]);
    assert.ok(browser.sentEvents.every((event) => event.body.type === "PAGEVIEW"));
  });

  it("keeps the same visitor id across visits and the same session id inside one visit", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    browser.advance(10 * MINUTE);
    tracker.trackPageView("/cart");

    const [first, second] = browser.sentEvents;
    assert.equal(first!.body.visitorId, second!.body.visitorId);
    assert.equal(first!.body.sessionId, second!.body.sessionId);
    assert.equal(browser.storageData.get(VISITOR_ID_STORAGE_KEY), first!.body.visitorId);
  });

  it("starts a new session after 30 minutes without activity but keeps the visitor id", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    browser.advance(31 * MINUTE);
    tracker.trackPageView("/store");

    const [first, second] = browser.sentEvents;
    assert.equal(first!.body.visitorId, second!.body.visitorId);
    assert.notEqual(first!.body.sessionId, second!.body.sessionId);
  });

  it("reuses a visitor id that was saved by an earlier visit", () => {
    const savedId = "11111111-1111-4111-8111-111111111111";
    const browser = createFakeBrowser({ initialStorage: { [VISITOR_ID_STORAGE_KEY]: savedId } });
    createTracker(browser).start("/");
    assert.equal(browser.sentEvents[0]!.body.visitorId, savedId);
  });

  it("replaces a damaged saved visitor id and a damaged saved session", () => {
    const browser = createFakeBrowser({
      initialStorage: { [VISITOR_ID_STORAGE_KEY]: "garbage", [SESSION_STORAGE_KEY]: "{not json" },
    });
    createTracker(browser).start("/");
    const event = browser.sentEvents[0]!;
    assert.equal(isUuid(event.body.visitorId), true);
    assert.equal(isUuid(event.body.sessionId), true);
  });

  it("keeps stable ids in memory when storage is blocked", () => {
    const browser = createFakeBrowser({ storageBlocked: true });
    const tracker = createTracker(browser);
    tracker.start("/");
    browser.advance(MINUTE);
    tracker.trackPageView("/store");

    assert.equal(browser.sentEvents.length, 2);
    const [first, second] = browser.sentEvents;
    assert.equal(first!.body.visitorId, second!.body.visitorId);
    assert.equal(first!.body.sessionId, second!.body.sessionId);
  });
});

describe("visitor tracker: staying online", () => {
  it("sends a HEARTBEAT every 30 seconds while the tab is visible and the visitor is active", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/");
    browser.tick();
    browser.emit("window", "scroll");
    browser.tick();

    assert.deepEqual(
      browser.sentEvents.map((event) => event.body.type),
      ["PAGEVIEW", "HEARTBEAT", "HEARTBEAT"],
    );
  });

  it("sends no heartbeat while the tab is hidden and one at once when it comes back (AC-11)", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/");
    browser.setTabVisible(false);
    browser.tick(3);
    assert.equal(browser.sentEvents.length, 1);

    browser.setTabVisible(true);
    assert.equal(browser.sentEvents.length, 2);
    assert.equal(browser.sentEvents[1]!.body.type, "HEARTBEAT");
  });

  it("pauses heartbeats after 5 minutes without any activity and resumes on the next touch", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/");
    browser.tick(12); // 6 minutes with nobody touching the page
    const heartbeatsBeforePause = browser.sentEvents.filter(
      (event) => event.body.type === "HEARTBEAT",
    ).length;
    // 30 s steps: heartbeats at 0.5 ... 5 minutes (10 of them), then the idle page goes quiet
    assert.equal(heartbeatsBeforePause, 10);
    const countWhenPaused = browser.sentEvents.length;
    browser.tick(4);
    assert.equal(browser.sentEvents.length, countWhenPaused);

    browser.emit("window", "pointerdown");
    assert.equal(browser.sentEvents.length, countWhenPaused + 1);
    assert.equal(browser.sentEvents.at(-1)!.body.type, "HEARTBEAT");
  });

  it("announces a page restored from the back/forward cache, but not a normal load", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/");
    browser.emit("window", "pageshow", { persisted: false });
    assert.equal(browser.sentEvents.length, 1);

    browser.emit("window", "pageshow", { persisted: true });
    assert.equal(browser.sentEvents.length, 2);
    assert.equal(browser.sentEvents[1]!.body.type, "HEARTBEAT");
  });
});

describe("visitor tracker: leaving", () => {
  it("sends LEAVE through the beacon with the current visit and does not renew it", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    const savedBefore = browser.storageData.get(SESSION_STORAGE_KEY);
    browser.advance(10_000);
    browser.emit("window", "pagehide");

    const leave = browser.sentEvents.at(-1)!;
    assert.equal(leave.via, "beacon");
    assert.equal(leave.body.type, "LEAVE");
    assert.equal(leave.body.sessionId, browser.sentEvents[0]!.body.sessionId);
    assert.equal(browser.storageData.get(SESSION_STORAGE_KEY), savedBefore);
  });

  it("falls back to a normal request when the beacon is refused", () => {
    const browser = createFakeBrowser({ beaconAccepted: false });
    createTracker(browser).start("/");
    browser.emit("window", "pagehide");

    const leave = browser.sentEvents.at(-1)!;
    assert.equal(leave.via, "send");
    assert.equal(leave.body.type, "LEAVE");
  });

  it("still sends LEAVE for the current visit when the saved visit was wiped from storage", () => {
    const browser = createFakeBrowser();
    createTracker(browser).start("/");
    browser.storageData.delete(SESSION_STORAGE_KEY);
    // the tracker keeps an in-memory copy of the visit, so the leave event still carries it
    browser.emit("window", "pagehide");
    const leave = browser.sentEvents.at(-1)!;
    assert.equal(leave.body.type, "LEAVE");
    assert.equal(leave.body.sessionId, browser.sentEvents[0]!.body.sessionId);
  });
});

describe("visitor tracker: never tracking when it must not (AC-12)", () => {
  it("sends nothing and registers nothing with ?upc_notrack=1", () => {
    const browser = createFakeBrowser({ search: "?upc_notrack=1" });
    const tracker = createTracker(browser);
    tracker.start("/");
    tracker.trackPageView("/store");
    browser.tick(3);
    browser.emit("window", "pagehide");

    assert.equal(browser.sentEvents.length, 0);
    assert.equal(browser.activeTimerCount(), 0);
    assert.equal(browser.activeHandlerCount(), 0);
    assert.equal(browser.storageData.has(VISITOR_ID_STORAGE_KEY), false);
  });

  it("stays silent on later visits once the owner opted out", () => {
    const browser = createFakeBrowser({ initialStorage: { [OPT_OUT_STORAGE_KEY]: "1" } });
    createTracker(browser).start("/");
    assert.equal(browser.sentEvents.length, 0);
  });

  it("sends nothing when Global Privacy Control is on", () => {
    const browser = createFakeBrowser({ privacySignal: true });
    const tracker = createTracker(browser);
    tracker.start("/");
    tracker.trackPageView("/store");
    browser.tick(2);

    assert.equal(browser.sentEvents.length, 0);
    assert.equal(browser.activeTimerCount(), 0);
    assert.equal(browser.activeHandlerCount(), 0);
  });

  it("sends nothing when the business id is not a uuid", () => {
    const browser = createFakeBrowser();
    createTracker(browser, "not-a-uuid").start("/");
    assert.equal(browser.sentEvents.length, 0);
    assert.equal(browser.activeTimerCount(), 0);
  });
});

describe("visitor tracker: lifecycle and safety", () => {
  it("start twice does not double the timers or the first page view", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    tracker.start("/");
    assert.equal(browser.sentEvents.length, 1);
    assert.equal(browser.activeTimerCount(), 1);
  });

  it("stop then start again (React strict mode) counts the landing page only once", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    tracker.stop();
    browser.advance(5);
    tracker.start("/");

    assert.equal(browser.sentEvents.length, 1);
    assert.equal(browser.activeTimerCount(), 1);
  });

  it("stop removes every timer and listener and silences the tracker", () => {
    const browser = createFakeBrowser();
    const tracker = createTracker(browser);
    tracker.start("/");
    tracker.stop();
    const countAfterStop = browser.sentEvents.length;

    browser.tick(2);
    browser.emit("window", "pagehide");
    tracker.trackPageView("/store");

    assert.equal(browser.sentEvents.length, countAfterStop);
    assert.equal(browser.activeTimerCount(), 0);
    assert.equal(browser.activeHandlerCount(), 0);
  });

  it("never throws, even when sending fails or the random source is missing", () => {
    const brokenSender = createFakeBrowser();
    brokenSender.environment.send = () => {
      throw new Error("network down");
    };
    const tracker = createTracker(brokenSender);
    assert.doesNotThrow(() => {
      tracker.start("/");
      tracker.trackPageView("/store");
      brokenSender.tick();
      brokenSender.emit("window", "pagehide");
    });

    const noRandom = createFakeBrowser();
    noRandom.environment.randomUuid = () => null;
    assert.doesNotThrow(() => createTracker(noRandom).start("/"));
    assert.equal(noRandom.sentEvents.length, 0);
  });
});
