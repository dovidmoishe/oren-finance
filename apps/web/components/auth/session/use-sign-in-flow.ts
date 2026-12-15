import { type PrivyEvents, type User, useLogin, useLoginWithEmail } from "@privy-io/react-auth";
import { useCallback, useEffect, useRef, useState } from "react";
import type { WalletSelection } from "@/services/wallet-selection";

type SignInFlowInput = {
  ready: boolean;
  authenticated: boolean;
  user: User | null;
  pathname: string;
  /** Set on the /login page: called once signed in, with whether to open Add money. */
  onSignedIn?: (openDeposit: boolean) => void;
  rememberSelection: (selection: WalletSelection) => void;
};

/**
 * Sign-in and what follows it: the email and wallet logins, the dialog, a new
 * account's personalization, and the first Add money step.
 */
export function useSignInFlow({ ready, authenticated, user, pathname, onSignedIn, rememberSelection }: SignInFlowInput) {
  const [depositOpen, setDepositOpen] = useState(false);
  const [onboardingUserId, setOnboardingUserId] = useState<string>();
  const [visible, setVisible] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const lastPersonalizedSignup = useRef<string>(undefined);
  const inApp = Boolean(onSignedIn) || pathname === "/app" || pathname.startsWith("/app/");
  const onboardingEnabled =
    process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "preview" ||
    process.env.NODE_ENV === "development";
  // On /login, hold the redirect from the moment a code is submitted until Privy reports
  // the login, so a new user's onboarding is set before the page leaves.
  const [loggingIn, setLoggingIn] = useState(false);
  const onLoginComplete: NonNullable<PrivyEvents['login']['onComplete']> = ({ user: signedInUser, isNewUser, wasAlreadyAuthenticated, loginMethod, loginAccount }) => {
    setLoggingIn(false);
    dialog.current?.close();
    setVisible(false);
    if (loginAccount?.type === 'wallet' && loginAccount.chainType === 'solana') {
      rememberSelection({ userId: signedInUser.id, address: loginAccount.address });
    }
    if (!isNewUser || wasAlreadyAuthenticated) return;
    if (inApp && onboardingEnabled && loginMethod === "email") {
      if (lastPersonalizedSignup.current === signedInUser.id) return;
      lastPersonalizedSignup.current = signedInUser.id;
      setOnboardingUserId(signedInUser.id);
    }
    if (loginMethod === 'email') setDepositOpen(true);
  };
  const { sendCode, loginWithCode: privyLoginWithCode } = useLoginWithEmail({ onComplete: onLoginComplete });
  const loginWithCode = useCallback<typeof privyLoginWithCode>(async (input) => {
    if (onSignedIn) setLoggingIn(true);
    try {
      return await privyLoginWithCode(input);
    } finally {
      // onComplete normally clears this first; never leave the page stuck if it does not.
      if (onSignedIn) setTimeout(() => setLoggingIn(false), 1500);
    }
  }, [privyLoginWithCode, onSignedIn]);
  const { login } = useLogin({ onComplete: onLoginComplete });

  // Another account signed in: its personalization and queued deposit are not this one's.
  if (onboardingUserId && ready && authenticated && user && user.id !== onboardingUserId) {
    setOnboardingUserId(undefined);
    setDepositOpen(false);
  }

  useEffect(() => {
    if (ready && authenticated && !onboardingUserId && !loggingIn) onSignedIn?.(depositOpen);
  }, [ready, authenticated, onboardingUserId, onSignedIn, depositOpen, loggingIn]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("deposit") === "1") {
      const frame = window.requestAnimationFrame(() => {
        setDepositOpen(true);
        url.searchParams.delete("deposit");
        window.history.replaceState(
          window.history.state,
          "",
          url.pathname + url.search + url.hash,
        );
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [pathname]);

  useEffect(() => {
    const element = dialog.current;
    if (visible && !authenticated) element?.showModal();
    else element?.close();
  }, [visible, authenticated]);

  return {
    inApp,
    dialog,
    visible,
    setVisible,
    depositOpen,
    setDepositOpen,
    onboardingUserId,
    setOnboardingUserId,
    sendCode,
    loginWithCode,
    login,
  };
}
