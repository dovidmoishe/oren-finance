"use client";

import { useRef, type PointerEvent } from "react";

/** How far a finger may drift and still count as a tap, in CSS pixels. */
const TAP_SLOP = 10;

/**
 * Tap handling for buttons inside a native popover that can scroll. Safari can
 * light-dismiss the popover before it dispatches a touch click, so a touch tap
 * is taken on pointerup instead. A press that moves past the slop, or that the
 * browser cancels to scroll, selects nothing. Mouse and keyboard keep `onClick`.
 */
export function useTouchTap<T>(onTap: (value: T) => void) {
  const start = useRef<{ value: T; x: number; y: number } | null>(null);
  return (value: T) => ({
    onPointerDown(event: PointerEvent) {
      if (event.pointerType !== "touch") return;
      // Keeps Safari from light-dismissing the popover; it does not stop scrolling.
      event.preventDefault();
      start.current = { value, x: event.clientX, y: event.clientY };
    },
    onPointerUp(event: PointerEvent) {
      const pressed = start.current;
      start.current = null;
      if (event.pointerType !== "touch" || !pressed || pressed.value !== value)
        return;
      const moved = Math.hypot(
        event.clientX - pressed.x,
        event.clientY - pressed.y,
      );
      if (moved <= TAP_SLOP) onTap(value);
    },
    onPointerCancel() {
      start.current = null;
    },
  });
}
