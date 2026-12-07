"use client";

import { WalletContext } from "@/components/auth/wallet-context";
import { LoaderCircle as LoaderCircleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { preconnect } from "react-dom";
import { AuthContext } from "@/components/auth/auth-context";
import { createLoadingSession, signedOutWallet } from "@/components/auth/loading-session";
import type { PublishedSession } from "@/components/auth/privy-auth";
import { loadPrivyAuth, usePrivyModule } from "@/components/auth/privy-module";
import { browserHasPrivySession, isPrivyTokenKey, PRIVY_ORIGIN } from "@/components/auth/privy-session-hint";
import {
  WalletModalContext,
  type WalletModalContextState,
} from "@/components/auth/wallet-modal-context";
import { useT } from "@/i18n/i18n";
import { recordPerformanceMetric } from "@/lib/performance-client";

const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();

/** Bound the entire restore, including the SDK download, without cancelling a late session. */
export const PRIVY_STILL_LOADING_MS = 8_000;
export const PRIVY_READY_TIMEOUT_MS = 28_000;

// Privy (with its bundled wallet libraries) is the largest part of the app's
// JavaScript. Visitors without a saved session never download it until they
// sign in; until a saved session restores, auth is "not ready".
const PrivyAuth = dynamic(loadPrivyAuth, { ssr: false });

/** `/deposit` and `/app/deposit` redirect to `?deposit=1`; `PrivySession` opens Add money for it. */
function hasDepositLink() {
  return new URLSearchParams(window.location.search).get("deposit") === "1";
}

// A saved session or an Add money link needs Privy straight away. Start the
// download while the page hydrates, instead of after it, and open Privy's
// connection alongside.
if (appId && typeof document !== "undefined" && (browserHasPrivySession() || hasDepositLink())) {
  preconnect(PRIVY_ORIGIN);
  void loadPrivyAuth();
}

const unconfiguredWallet = signedOutWallet(false, () => {});
const unconfiguredModal: WalletModalContextState = {
  visible: false,
  setVisible() {},
};

type ProviderProps = {
  children?: React.ReactNode;
  onSignedIn?: (openDeposit: boolean) => void;
  /** Marketing pages: keep the page's own look instead of the product shell and theme. */
  bare?: boolean;
};

export function AppProviders({ children, onSignedIn, bare = false }: ProviderProps) {
  const t = useT();
  const shell = !onSignedIn && !bare;
  return (
    <div className={onSignedIn ? "w-full" : bare ? "contents" : "oren-app min-h-screen bg-background text-foreground"} data-oren-product={shell ? "" : undefined}>
      {appId ? (
        <DeferredPrivy appId={appId} onSignedIn={onSignedIn}>{children}</DeferredPrivy>
      ) : (
        <WalletContext.Provider value={unconfiguredWallet}>
          <WalletModalContext.Provider value={unconfiguredModal}>
            {onSignedIn ? <p role="status">{t("connections.signInUnavailable")}</p> : children}
          </WalletModalContext.Provider>
        </WalletContext.Provider>
      )}
    </div>
  );
}

/** Another tab signing in or out changes Privy's tokens; read the hint again then. */
function subscribeSessionHint(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (isPrivyTokenKey(event.key)) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

/**
 * Whether this page has seen a saved Privy session. It stays true: signing out
 * removes the tokens, and only a mounted Privy can then publish the signed-out
 * session and open sign-in again.
 */
let sessionSeen = false;
function sessionHint() {
  sessionSeen ||= browserHasPrivySession();
  return sessionSeen;
}

/** The server cannot see web storage, so it and hydration render "not ready". */
const unknownSessionHint = () => null;

function DeferredPrivy({
  appId,
  children,
  onSignedIn,
}: ProviderProps & { appId: string }) {
  const t = useT();
  const pathname = usePathname();
  const [session, setSession] = useState<PublishedSession>();
  const [restoreStarted] = useState(() => Date.now());
  // null on the server and while hydrating; then whether this page has seen a session to restore.
  const savedSession = useSyncExternalStore(subscribeSessionHint, sessionHint, unknownSessionHint);
  const [requested, setRequested] = useState(false);
  const [signInPending, setSignInPending] = useState(false);
  const [loading] = useState(() => createLoadingSession((request) => {
    setRequested(true);
    if (request === "signIn") setSignInPending(true);
  }));
  const { moduleLoaded, restoreError } = usePrivyModule();
  const [stillLoading, setStillLoading] = useState(false);
  const [restoreTimedOut, setRestoreTimedOut] = useState(false);
  // A saved session restores at once (its download already started); otherwise
  // Privy loads when the visitor asks to sign in or add money. Both stay true,
  // so Privy stays mounted once it starts.
  const startPrivy = Boolean(onSignedIn) || requested || savedSession === true;
  // Nothing to restore: this browser is signed out until Privy says otherwise.
  const signedOut = savedSession === false;

  useEffect(() => {
    // An Add money link needs Privy even when signed out. `PrivySession` then
    // opens the dialog and removes the link, as it does for a signed-in visitor.
    if (!hasDepositLink()) return;
    const frame = window.requestAnimationFrame(() => setRequested(true));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => {
    // Restores only: a sign-in started by a click would also time the visitor's pause.
    if (session?.auth.ready && !requested) recordPerformanceMetric({ name: "account-ready", value: Date.now() - restoreStarted });
  }, [restoreStarted, session?.auth.ready, requested]);

  useEffect(() => {
    // Timed from the moment Privy is needed: at load for a saved session, at the click otherwise.
    if (!startPrivy || session?.auth.ready || restoreError) return;
    const still = window.setTimeout(() => setStillLoading(true), PRIVY_STILL_LOADING_MS);
    const timeout = window.setTimeout(() => setRestoreTimedOut(true), PRIVY_READY_TIMEOUT_MS);
    return () => {
      window.clearTimeout(still);
      window.clearTimeout(timeout);
    };
  }, [startPrivy, restoreError, session?.auth.ready]);

  useEffect(() => {
    if (session) loading.replay(session);
  }, [loading, session]);

  const current = session ?? loading;
  const privyReady = Boolean(current.auth.ready);
  const failed = Boolean(restoreError);
  const timedOut = restoreTimedOut && !privyReady && !failed;
  // The failed import never publishes a session, so a queued sign-in cannot open. Reload instead.
  const retryFailedImport = () => window.location.reload();
  const auth = failed
    ? {
        ...loading.auth,
        ready: true,
        authenticated: false,
        restoreError,
        restoreTimedOut: false,
        open: retryFailedImport,
        openDeposit: retryFailedImport,
      }
    : timedOut
      ? {
          ...current.auth,
          restoreTimedOut: true,
          // There is no login UI to open until the SDK download completes.
          open: moduleLoaded ? current.auth.open : retryFailedImport,
          openDeposit: moduleLoaded ? current.auth.openDeposit : retryFailedImport,
        }
      : signedOut && !privyReady
        // Nothing to restore, so this browser is signed out until Privy says otherwise.
        ? { ...current.auth, ready: true, authenticated: false, busy: signInPending && !session }
        : current.auth;
  const wallet = failed
    ? signedOutWallet(false, retryFailedImport)
    : signedOut && !privyReady ? loading.idleWallet : current.wallet;
  const modal = failed ? { visible: false, setVisible(next: boolean) { if (next) retryFailedImport(); } } : current.modal;
  return (
    <>
      {failed || timedOut ? (
        <div
          className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-surface px-4 py-3 text-sm text-warning"
          role="alert"
        >
          <span>{t("auth.restoreSlow")}</span>
          <button className="font-semibold underline" onClick={() => window.location.reload()} type="button">
            {t("auth.reload")}
          </button>
        </div>
      ) : stillLoading && !privyReady ? (
        <div className="mx-auto flex max-w-6xl items-center px-4 py-3 text-sm text-muted" role="status">
          {t("auth.restoreStillLoading")}
        </div>
      ) : null}
      <AuthContext.Provider value={auth}>
        <WalletContext.Provider value={wallet}>
          <WalletModalContext.Provider value={modal}>
            {children}
          </WalletModalContext.Provider>
        </WalletContext.Provider>
      </AuthContext.Provider>
      {signInPending && !session && !failed ? (
        // Shown from the click until Privy's sign-in dialog can take over.
        <div className="fixed inset-0 z-50 grid place-items-center bg-scrim/30 p-4">
          <div aria-live="polite" className="flex w-full max-w-md items-start gap-3 rounded-2xl border border-border bg-panel p-6 text-foreground shadow-xl" role="status">
            <LoaderCircleIcon aria-hidden="true" className="mt-0.5 shrink-0 text-muted motion-safe:animate-spin" size={18} strokeWidth={1.5} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t("auth.title")}</p>
              <p className="mt-1 text-sm text-muted">{t("auth.waiting")}</p>
            </div>
            <button className="text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus" onClick={() => { loading.cancelSignIn(); setSignInPending(false); }} type="button">
              {t("auth.close")}
            </button>
          </div>
        </div>
      ) : null}
      {onSignedIn && !session && !failed && !timedOut && !stillLoading ? <p role="status" className="py-8 text-center text-sm text-muted">{t("auth.waiting")}</p> : null}
      {/* Rendered beside the app so Privy loading in never remounts the page. */}
      {startPrivy ? <PrivyAuth appId={appId} onSession={setSession} onSignedIn={onSignedIn} /> : null}
    </>
  );
}
