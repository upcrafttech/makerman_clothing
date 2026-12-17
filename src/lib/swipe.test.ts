import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectHorizontalSwipe } from "./swipe.ts";

describe("detectHorizontalSwipe", () => {
  it("detects left and right horizontal swipes past the distance threshold", () => {
    assert.equal(detectHorizontalSwipe(200, 100, 120, 108), "left");
    assert.equal(detectHorizontalSwipe(120, 100, 210, 112), "right");
  });

  it("ignores short taps below the minimum swipe distance", () => {
    assert.equal(detectHorizontalSwipe(100, 100, 80, 102), null);
    assert.equal(detectHorizontalSwipe(100, 100, 120, 100), null);
  });

  it("ignores predominantly vertical scroll gestures", () => {
    assert.equal(detectHorizontalSwipe(100, 100, 145, 220), null);
    assert.equal(detectHorizontalSwipe(100, 220, 55, 100), null);
  });
});
