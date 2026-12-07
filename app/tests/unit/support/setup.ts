import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * Node 25+ defines its own `localStorage` and `sessionStorage` globals, which
 * are unusable without `--localstorage-file` and hide jsdom's. Point both back
 * at jsdom's so `window.localStorage` behaves like a browser's. Each test
 * starts with empty storage, and one that replaces the global (to simulate
 * blocked storage) gets jsdom's back afterwards.
 */
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;

function installJsdomStorage(window: Window) {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
    window[name].clear();
  }
}

if (dom) installJsdomStorage(dom.window);

afterEach(() => {
  cleanup();
  if (dom) installJsdomStorage(dom.window);
});
