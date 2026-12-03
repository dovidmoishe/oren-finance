"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Makes a full-screen overlay behave as a modal: everything outside it is inert, focus
 * moves to its `[data-autofocus]` control (or the overlay itself), Escape calls `onEscape`,
 * and focus goes back where it was when the overlay closes.
 */
export function useDialog(ref: RefObject<HTMLElement | null>, onEscape?: () => void) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Every sibling along the way up to <body> goes inert, so Tab and screen readers stay inside.
    const made: HTMLElement[] = [];
    for (let node: HTMLElement | null = dialog; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement?.children ?? []) {
        if (sibling === node || !(sibling instanceof HTMLElement) || sibling.hasAttribute("inert")) continue;
        sibling.setAttribute("inert", "");
        made.push(sibling);
      }
    }

    const target = dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog;
    if (target === dialog && !dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && escape.current) {
        event.preventDefault();
        escape.current();
      }
    };
    dialog.addEventListener("keydown", onKey);
    return () => {
      dialog.removeEventListener("keydown", onKey);
      for (const element of made) element.removeAttribute("inert");
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [ref]);
}
