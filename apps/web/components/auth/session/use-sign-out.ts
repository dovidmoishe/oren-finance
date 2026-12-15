import { type RefObject, useCallback, useState } from "react";
import { clearWalletData } from "./clear-wallet-data";

type SignOutInput = {
  logout: () => Promise<void>;
  /** Shared with wallet setup, so the two never overlap. */
  actionLockRef: RefObject<boolean>;
  setSigningOut: (signingOut: boolean) => void;
  setError: (error: string | undefined) => void;
  setOnboardingUserId: (userId: string | undefined) => void;
  setDepositOpen: (open: boolean) => void;
  setVisible: (visible: boolean) => void;
  forgetAttempts: () => void;
};

/** Ends the session: wallet data is dropped first, so nothing from it outlives the logout. */
export function useSignOut({
  logout, actionLockRef, setSigningOut, setError, setOnboardingUserId, setDepositOpen, setVisible, forgetAttempts,
}: SignOutInput) {
  const [busy, setBusy] = useState(false);
  const signOut = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSigningOut(true);
    setOnboardingUserId(undefined);
    setDepositOpen(false);
    setBusy(true);
    setError(undefined);
    clearWalletData();
    try {
      await logout();
      setVisible(false);
      setDepositOpen(false);
      forgetAttempts();
    } catch {
      setError("Unable to sign out. Please try again.");
    } finally {
      actionLockRef.current = false;
      setBusy(false);
      setSigningOut(false);
    }
  }, [logout, actionLockRef, setSigningOut, setError, setOnboardingUserId, setDepositOpen, setVisible, forgetAttempts]);
  return { signOut, busy };
}
