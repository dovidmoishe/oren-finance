import type { User } from "@privy-io/react-auth";
import { useCreateWallet } from "@privy-io/react-auth/solana";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

type SetupState = { userId: string; pending: boolean; error?: string };

type EmbeddedWalletSetupInput = {
  ready: boolean;
  authenticated: boolean;
  user: User | null;
  signingOut: boolean;
  hasLinkedWallet: boolean;
  /** Shared with sign-out, so setup never starts while the session is ending. */
  actionLockRef: RefObject<boolean>;
  currentUser: RefObject<string | undefined>;
  /** The /login page only signs in; the app creates the wallet after the redirect. */
  automatic: boolean;
};

/**
 * Creates the embedded wallet for an email account that has none: one
 * automatic attempt per user, and again only when asked. A late result from a
 * previous user never lands on the next one.
 */
export function useEmbeddedWalletSetup({
  ready, authenticated, user, signingOut, hasLinkedWallet, actionLockRef, currentUser, automatic,
}: EmbeddedWalletSetupInput) {
  const { createWallet } = useCreateWallet();
  const setupAttempted = useRef(new Set<string>());
  const setupInFlight = useRef(new Set<string>());
  const [setup, setSetup] = useState<SetupState>();

  // Own creation explicitly for the custom email flow, with one automatic attempt per user.
  const setupWallet = useCallback(async () => {
    if (
      !ready ||
      !authenticated ||
      !user ||
      !user.email?.address ||
      signingOut ||
      hasLinkedWallet ||
      actionLockRef.current ||
      setupInFlight.current.has(user.id)
    )
      return;
    const userId = user.id;
    setupInFlight.current.add(userId);
    setupAttempted.current.add(userId);
    setSetup({ userId, pending: true });
    try {
      await createWallet();
    } catch {
      if (currentUser.current === userId)
        setSetup({
          userId,
          pending: false,
          error: "We couldn’t prepare your wallet. Please retry.",
        });
    } finally {
      setupInFlight.current.delete(userId);
      if (currentUser.current === userId)
        setSetup((previous) =>
          previous?.userId === userId
            ? { ...previous, pending: false }
            : previous,
        );
    }
  }, [ready, authenticated, user, signingOut, hasLinkedWallet, createWallet, actionLockRef, currentUser]);

  useEffect(() => {
    if (automatic && user && !setupAttempted.current.has(user.id)) void setupWallet();
  }, [user, setupWallet, automatic]);

  /** Lets sign-out allow a fresh automatic attempt for the next sign-in. */
  const forgetAttempts = useCallback(() => setupAttempted.current.clear(), []);

  const forUser = setup && setup.userId === user?.id ? setup : undefined;
  return {
    setupWallet,
    forgetAttempts,
    pending: forUser?.pending ?? false,
    error: forUser?.error,
  };
}
