export type SwipeDirection = "left" | "right";

const DEFAULT_MIN_SWIPE_PX = 40;
const HORIZONTAL_DOMINANCE_RATIO = 1.2;

/**
 * Classifies a pointer/touch gesture between start and end coordinates as a horizontal swipe,
 * ignoring short taps and predominantly vertical scroll gestures.
 */
export function detectHorizontalSwipe(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  minDistance = DEFAULT_MIN_SWIPE_PX,
): SwipeDirection | null {
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);

  if (absX < minDistance || absX <= absY * HORIZONTAL_DOMINANCE_RATIO) {
    return null;
  }

  return deltaX < 0 ? "left" : "right";
}
