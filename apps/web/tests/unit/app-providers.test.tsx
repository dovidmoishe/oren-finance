// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrenAuth } from "@/components/auth/auth-context";
import type { PublishedSession } from "@/components/auth/privy-auth";
import type { WalletContextState } from "@/components/auth/wallet-context";
import type { WalletModalContextState } from "@/components/auth/wallet-modal-context";
import en from "@/i18n/messages/en.json";

/**
 * AppProviders with the real lazy loading, session hint, chunk recovery and
 * timers. Only Privy itself is replaced: a stand-in that counts its downloads
 * and renders, and lets the test publish the session Privy would.
 */
const privy = vi.hoisted(() => ({
  imports: 0,
  fail: false,
  gate: undefined as Promise<void> | undefined,
  publish: undefined as ((session: PublishedSession) => void) | undefined,
  preconnects: [] as string[],
  pathname: "/app",
}));

vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  preconnect: (href: string) => privy.preconnects.push(href),
}));
vi.mock("next/navigation", () => ({ usePathname: () => privy.pathname }));
vi.mock("@/lib/performance-client", () => ({ recordPerformanceMetric() {} }));

const storage = window.localStorage;
const reload = vi.fn();
let currentPage: { unmount: () => void } | undefined;
/** Whether Privy is mounted beside the app. */
const privyMounted = () => screen.queryByTestId("privy") !== null;
const page = { search: "" };

type Seen = { auth: OrenAuth; wallet: WalletContextState | null; modal: WalletModalContextState };

/** A fresh page load: module state (the download, the session hint) starts over. */
async function mountProviders({
  local = {}, search = "", pathname = "/app", appId = "offline-app", onSignedIn,
}: { local?: Record<string, string>; search?: string; pathname?: string; appId?: string; onSignedIn?: (deposit: boolean) => void } = {}) {
  vi.resetModules();
  storage.clear();
  for (const [key, value] of Object.entries(local)) storage.setItem(key, value);
  page.search = search;
  privy.pathname = pathname;
  privy.publish = undefined;
  currentPage?.unmount();
  vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", appId);
  // Registered per page load so each load counts its own download.
  vi.doMock("@/components/auth/privy-auth", async () => {
    privy.imports += 1;
    if (privy.gate) await privy.gate;
    if (privy.fail) {
      const error = new Error("Loading chunk 884 failed.");
      error.name = "ChunkLoadError";
      throw error;
    }
    return {
      PrivyAuth({ onSession }: { onSession: (session: PublishedSession) => void }) {
        privy.publish = onSession;
        return <span data-testid="privy" />;
      },
    };
  });
  const providers = await import("@/app/providers");
  const { AuthContext } = await import("@/components/auth/auth-context");
  const { WalletContext } = await import("@/components/auth/wallet-context");
  const { WalletModalContext } = await import("@/components/auth/wallet-modal-context");
  const { renderWithProviders } = await import("./support/render");
  const seen = {} as Seen;
  function Probe() {
    seen.auth = useContext(AuthContext);
    seen.wallet = useContext(WalletContext);
    seen.modal = useContext(WalletModalContext);
    return (
      <>
        <p>shell</p>
        <button onClick={seen.auth.open} type="button">Open sign-in</button>
        <button onClick={seen.auth.openDeposit} type="button">Open Add money</button>
        <button onClick={seen.auth.prefetch} type="button">Hover sign-in</button>
      </>
    );
  }
  const tree = () => <providers.AppProviders onSignedIn={onSignedIn}><Probe /></providers.AppProviders>;
  const view = renderWithProviders(tree());
  currentPage = view;
  await settle();
  return {
    ...view,
    /** A client-side navigation: the pathname and query change without a reload. */
    async navigate(path: string, query = "") {
      privy.pathname = path;
      page.search = query;
      view.rerender(tree());
      await settle(FRAME_MS);
    },
    seen,
    stillMs: providers.PRIVY_STILL_LOADING_MS,
    timeoutMs: providers.PRIVY_READY_TIMEOUT_MS,
    publish(auth: Partial<OrenAuth>) {
      act(() => privy.publish!({
        auth: auth as OrenAuth,
        wallet: { connected: Boolean(auth.authenticated) } as WalletContextState,
        modal: { visible: false, setVisible() {} },
      }));
    },
  };
}

/** Advances the clock by exactly `ms`, then lets pending imports and effects run. */
async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  for (let round = 0; round < 3; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

/** One animation frame, for effects that wait for the next paint. */
const FRAME_MS = 20;

function click(name: string) {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  privy.imports = 0;
  privy.fail = false;
  privy.gate = undefined;
  privy.preconnects = [];
  reload.mockReset();
  window.sessionStorage.clear();
  vi.stubGlobal("location", {
    get search() { return page.search; },
    get href() { return `http://localhost:3000/app${page.search}`; },
    pathname: "/app",
    hash: "",
    origin: "http://localhost:3000",
    protocol: "http:",
    host: "localhost:3000",
    reload,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const savedSession = { "privy:token": "\"t\"", "privy:refresh_token": "\"r\"" };

describe("before Privy loads", () => {
  it("renders the app with auth not ready and every money action refused", async () => {
    const app = await mountProviders({ local: savedSession });
    expect(screen.getByText("shell")).toBeInTheDocument();
    const { auth, wallet, modal } = app.seen;
    expect(auth).toMatchObject({ configured: true, ready: false, authenticated: false });
    expect(auth.address).toBeUndefined();
    expect(wallet).toMatchObject({ connected: false, connecting: true, publicKey: null, signMessage: undefined });
    expect(modal.visible).toBe(false);
    await expect(auth.authorizeTrade("approval", null)).rejects.toThrow(/Sign in/);
    await expect(wallet!.sendTransaction({} as never, {} as never)).rejects.toThrow(/Review and confirm/);
    await expect(auth.getAccessToken()).resolves.toBeNull();
  });

  it("without a Privy app id, sign-in is unavailable and the wallet stays disconnected", async () => {
    const app = await mountProviders({ appId: "" });
    expect(screen.getByText("shell")).toBeInTheDocument();
    expect(app.seen.auth.configured).toBe(false);
    expect(app.seen.wallet).toMatchObject({ connected: false, connecting: false });
    expect(privy.imports).toBe(0);
  });

  it("without a Privy app id, the login page says sign-in is unavailable", async () => {
    await mountProviders({ appId: "", onSignedIn: vi.fn() });
    expect(screen.getByRole("status")).toHaveTextContent(en.connections.signInUnavailable);
    expect(screen.queryByText("shell")).not.toBeInTheDocument();
  });
});

describe("a browser without a saved session", () => {
  it("shows Sign in at once and never downloads Privy", async () => {
    const app = await mountProviders({ local: { "privy:caid": "analytics-id", "oren-theme": "light" } });
    expect(app.seen.auth).toMatchObject({ ready: true, authenticated: false, busy: false });
    expect(privy.imports).toBe(0);
    expect(privyMounted()).toBe(false);
    expect(privy.preconnects).toEqual([]);
    await settle(60_000);
    expect(screen.queryByText(en.auth.restoreStillLoading)).not.toBeInTheDocument();
    expect(screen.queryByText(en.auth.restoreSlow)).not.toBeInTheDocument();
    expect(app.seen.auth.restoreTimedOut).toBeUndefined();
  });

  it("loads Privy on demand, shows progress, then opens Privy's dialog", async () => {
    const app = await mountProviders();
    click("Hover sign-in");
    await settle();
    expect(privy.imports).toBe(1);
    expect(privyMounted()).toBe(false);

    click("Open sign-in");
    await settle();
    expect(privyMounted()).toBe(true);
    const waiting = screen.getAllByRole("status").find((node) => node.textContent?.includes(en.auth.title));
    expect(waiting).toHaveTextContent(en.auth.waiting);
    expect(app.seen.auth).toMatchObject({ busy: true, ready: true });

    const open = vi.fn();
    app.publish({ ready: false, authenticated: false, configured: true, open, openDeposit: vi.fn() });
    await settle();
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(en.auth.title)).not.toBeInTheDocument();
    expect(app.seen.auth).toMatchObject({ ready: true, authenticated: false });

    app.publish({ ready: true, authenticated: true, configured: true, address: "wallet", open() {}, openDeposit() {} });
    expect(app.seen.auth).toMatchObject({ authenticated: true, address: "wallet" });
  });

  it("forgets a sign-in whose waiting notice was closed, while Privy keeps loading", async () => {
    const app = await mountProviders();
    click("Open sign-in");
    await settle();
    click(en.auth.close);
    expect(screen.queryByText(en.auth.waiting)).not.toBeInTheDocument();
    const open = vi.fn();
    app.publish({ ready: true, authenticated: false, configured: true, open, openDeposit: vi.fn() });
    await settle();
    expect(open).not.toHaveBeenCalled();
  });

  it("restores here too when another tab signs in", async () => {
    await mountProviders();
    expect(privyMounted()).toBe(false);
    storage.setItem("privy:token", "\"t\"");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "privy:token" }));
    });
    await settle();
    expect(privyMounted()).toBe(true);
  });

  it("loads Privy for an Add money link and leaves the link to Privy", async () => {
    const app = await mountProviders({ search: "?deposit=1" });
    await settle(FRAME_MS);
    expect(privy.imports).toBe(1);
    expect(privy.preconnects).toEqual(["https://auth.privy.io"]);
    expect(privyMounted()).toBe(true);
    // Sign in stays usable while Privy loads.
    expect(app.seen.auth).toMatchObject({ ready: true, authenticated: false });
    const openDeposit = vi.fn();
    app.publish({ ready: true, authenticated: false, configured: true, open() {}, openDeposit });
    await settle();
    // PrivySession opens Add money from the link itself; nothing is replayed on top.
    expect(openDeposit).not.toHaveBeenCalled();
    await settle(FRAME_MS);
    expect(privyMounted()).toBe(true);
  });

  it("loads Privy for an Add money link reached by client-side navigation", async () => {
    const app = await mountProviders({ pathname: "/" });
    expect(privyMounted()).toBe(false);
    await app.navigate("/app", "?deposit=1");
    expect(privyMounted()).toBe(true);
    expect(app.seen.auth.ready).toBe(true);
  });

  it("replays an Add money request into the loaded session", async () => {
    const app = await mountProviders();
    click("Open Add money");
    await settle();
    const openDeposit = vi.fn();
    app.publish({ ready: true, authenticated: true, configured: true, open() {}, openDeposit });
    await settle();
    expect(openDeposit).toHaveBeenCalledTimes(1);
  });
});

describe("a browser with a saved session", () => {
  it("starts the download before the first render and restores without an idle wait", async () => {
    const app = await mountProviders({ local: savedSession });
    expect(privy.imports).toBe(1);
    expect(privy.preconnects).toEqual(["https://auth.privy.io"]);
    expect(privyMounted()).toBe(true);
    expect(app.seen.auth.ready).toBe(false);
    app.publish({ ready: true, authenticated: true, configured: true, address: "wallet", open() {}, openDeposit() {} });
    expect(app.seen.auth.authenticated).toBe(true);
  });

  it("keeps Privy mounted after signing out, so Sign in opens again", async () => {
    const app = await mountProviders({ local: savedSession });
    app.publish({ ready: true, authenticated: true, configured: true, address: "wallet", open() {}, openDeposit() {} });
    // Privy's logout removes its tokens in this tab, where no storage event fires.
    storage.removeItem("privy:token");
    storage.removeItem("privy:refresh_token");
    const open = vi.fn();
    app.publish({ ready: true, authenticated: false, configured: true, open, openDeposit() {} });
    click("Open sign-in");
    expect(open).toHaveBeenCalledTimes(1);
    expect(app.seen.auth.authenticated).toBe(false);
    // Signing out in another tab: Privy stays to report it here.
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "privy:token" }));
    });
    await settle();
    expect(privyMounted()).toBe(true);
  });

  it("times the restore from the start of the download and does not restart it when Privy loads", async () => {
    let release!: () => void;
    privy.gate = new Promise((resolve) => { release = resolve; });
    const app = await mountProviders({ local: savedSession });
    await settle(app.stillMs - 1);
    expect(screen.queryByText(en.auth.restoreStillLoading)).not.toBeInTheDocument();
    await settle(1);
    expect(screen.getByText(en.auth.restoreStillLoading)).toBeInTheDocument();
    expect(screen.queryByText(en.auth.restoreSlow)).not.toBeInTheDocument();

    release();
    await settle();
    await settle(app.timeoutMs - app.stillMs);
    expect(screen.getByRole("alert")).toHaveTextContent(en.auth.restoreSlow);
    expect(screen.getByRole("button", { name: en.auth.reload })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/preview/i);
    expect(app.seen.auth).toMatchObject({ restoreTimedOut: true, ready: false, authenticated: false });
    // Privy is loaded, so Sign in waits for it rather than reloading.
    click("Open sign-in");
    expect(reload).not.toHaveBeenCalled();
  });

  it("offers Reload for a stalled download, and a late ready session clears it", async () => {
    privy.gate = new Promise(() => {});
    const app = await mountProviders({ local: savedSession });
    await settle(app.timeoutMs);
    expect(screen.getByRole("alert")).toHaveTextContent(en.auth.restoreSlow);
    expect(app.seen.auth).toMatchObject({ restoreTimedOut: true, ready: false });
    // There is no sign-in UI until the download finishes, so Sign in reloads.
    click("Open sign-in");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("clears the timeout notice when a late session arrives", async () => {
    let release!: () => void;
    privy.gate = new Promise((resolve) => { release = resolve; });
    const app = await mountProviders({ local: savedSession });
    await settle(app.timeoutMs);
    expect(screen.getByRole("alert")).toHaveTextContent(en.auth.restoreSlow);
    release();
    await settle();
    app.publish({ ready: true, authenticated: true, configured: true });
    await settle();
    expect(screen.queryByText(en.auth.restoreSlow)).not.toBeInTheDocument();
    expect(app.seen.auth.restoreTimedOut).toBeUndefined();
    expect(app.seen.auth.authenticated).toBe(true);
  });

  it("reloads once for a failed download, then shows Reload instead of waiting", async () => {
    privy.fail = true;
    await mountProviders({ local: savedSession });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(en.auth.restoreSlow)).not.toBeInTheDocument();

    // The reloaded page fails again for the same deploy: no second reload.
    const app = await mountProviders({ local: savedSession });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent(en.auth.restoreSlow);
    expect(screen.getByRole("button", { name: en.auth.reload })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/preview/i);
    expect(app.seen.auth).toMatchObject({ ready: true, authenticated: false, restoreError: "auth.restoreSlow" });
    click("Open sign-in");
    expect(reload).toHaveBeenCalledTimes(2);
    click("Open Add money");
    expect(reload).toHaveBeenCalledTimes(3);
    click(en.auth.reload);
    expect(reload).toHaveBeenCalledTimes(4);
  });
});
