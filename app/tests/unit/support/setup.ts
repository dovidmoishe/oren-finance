import { afterEach, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Tests run in node unless they opt into jsdom with a `@vitest-environment jsdom`
 * docblock. Only those load the DOM helpers.
 *
 * Node 25+ defines its own `localStorage` and `sessionStorage` globals, which
 * are unusable without `--localstorage-file` and hide jsdom's. Point both back
 * at jsdom's so `window.localStorage` behaves like a browser's. Each test
 * starts with empty storage, and one that replaces the global (to simulate
 * blocked storage) gets jsdom's back afterwards.
 */
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;

if (dom) {
  await import("@testing-library/jest-dom/vitest");
  const { cleanup } = await import("@testing-library/react");

  const installJsdomStorage = (window: Window) => {
    for (const name of ["localStorage", "sessionStorage"] as const) {
      Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
      window[name].clear();
    }
  };

  installJsdomStorage(dom.window);
  afterEach(() => {
    cleanup();
    installJsdomStorage(dom.window);
  });
}
