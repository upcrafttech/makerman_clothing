import { useCallback, useRef } from "react";
import { detectHorizontalSwipe } from "@/lib/swipe";

interface UseHorizontalSwipeOptions {
  enabled?: boolean;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}

/**
 * Provides pointer/touch handlers for horizontal swiping while suppressing the trailing click event
 * immediately after a completed swipe gesture.
 */
export function useHorizontalSwipe({
  enabled = true,
  onSwipeLeft,
  onSwipeRight,
}: UseHorizontalSwipeOptions) {
  const startPointRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const didSwipeRef = useRef(false);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (!enabled) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      didSwipeRef.current = false;
      startPointRef.current = {
        x: event.clientX,
        y: event.clientY,
        pointerId: event.pointerId,
      };
    },
    [enabled],
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent) => {
      const startPoint = startPointRef.current;
      startPointRef.current = null;
      if (!enabled || !startPoint || startPoint.pointerId !== event.pointerId) return;

      const direction = detectHorizontalSwipe(
        startPoint.x,
        startPoint.y,
        event.clientX,
        event.clientY,
      );
      if (!direction) return;

      didSwipeRef.current = true;
      if (direction === "left") {
        onSwipeLeft();
      } else {
        onSwipeRight();
      }
    },
    [enabled, onSwipeLeft, onSwipeRight],
  );

  const onPointerCancel = useCallback(() => {
    startPointRef.current = null;
  }, []);

  /** Returns true once if a swipe just completed so click handlers can ignore it. */
  const consumeDidSwipe = useCallback((): boolean => {
    if (!didSwipeRef.current) return false;
    didSwipeRef.current = false;
    return true;
  }, []);

  return {
    swipeHandlers: {
      onPointerDown,
      onPointerUp,
      onPointerCancel,
    },
    consumeDidSwipe,
  };
}
