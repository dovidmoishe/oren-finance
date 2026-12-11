// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
  };
}

function chunkError() {
  const error = new Error("Loading chunk 884 failed.");
  error.name = "ChunkLoadError";
  return error;
}

/** A fresh page: the module keeps per-document state, the session storage persists across reloads. */
async function loadPage() {
  vi.resetModules();
  return import("@/lib/chunk-reload");
}

let reload: ReturnType<typeof vi.fn>;
let tabStorage: ReturnType<typeof memoryStorage>;

beforeEach(() => {
  reload = vi.fn();
  tabStorage = memoryStorage();
  vi.stubEnv("NEXT_PUBLIC_COMMIT_SHA", "deploy-sha");
  vi.stubGlobal("location", { ...window.location, reload });
  vi.stubGlobal("sessionStorage", tabStorage);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("chunk load recovery", () => {
  it("reloads once for a chunk error, then asks for a manual reload", async () => {
    const first = await loadPage();
    const gaveUp = vi.fn();
    first.installChunkLoadRecovery(gaveUp);
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("Failed to fetch"), message: "Failed to fetch" }));
    // A script error event without a chunk error object is not a chunk failure.
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("script"), message: "Loading chunk 9 failed.", filename: "/_next/static/chunks/old.js" }));
    expect(reload).not.toHaveBeenCalled();

    window.dispatchEvent(new ErrorEvent("error", { error: chunkError(), message: "Loading chunk 884 failed." }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(gaveUp).not.toHaveBeenCalled();
    window.dispatchEvent(new ErrorEvent("error", { error: chunkError(), message: "Loading chunk 884 failed." }));
    expect(reload).toHaveBeenCalledTimes(1);

    // After the reload the same deploy fails again: give up and let the page offer Reload.
    const second = await loadPage();
    const secondGaveUp = vi.fn();
    second.installChunkLoadRecovery(secondGaveUp);
    const rejection = new Event("unhandledrejection", { cancelable: true }) as PromiseRejectionEvent;
    Object.defineProperty(rejection, "reason", { value: chunkError() });
    window.dispatchEvent(rejection);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(secondGaveUp).toHaveBeenCalledTimes(1);
    expect(rejection.defaultPrevented).toBe(true);
  });

  it("does not reload a second time for the same deploy, however much later", async () => {
    const storage = memoryStorage();
    const reloads: string[] = [];
    const first = await loadPage();
    expect(first.reloadOnceForChunkFailure(() => reloads.push("first"), storage)).toBe(true);
    expect(first.reloadOnceForChunkFailure(() => reloads.push("a day later"), storage)).toBe(false);
    const second = await loadPage();
    expect(second.reloadOnceForChunkFailure(() => reloads.push("next page"), storage)).toBe(false);
    expect(reloads).toEqual(["first"]);
  });

  it("reloads once more for a new deploy", async () => {
    const storage = memoryStorage();
    const page = await loadPage();
    expect(page.reloadOnceForChunkFailure(() => {}, storage)).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_COMMIT_SHA", "next-sha");
    expect(page.reloadOnceForChunkFailure(() => {}, storage)).toBe(true);
  });

  it("falls through to manual recovery when sessionStorage is blocked", async () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    });
    const page = await loadPage();
    expect(page.reloadOnceForChunkFailure()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
