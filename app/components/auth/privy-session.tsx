"use client";

import { useLinkAccount, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { WalletContext } from "@/components/auth/wallet-context";
import { useT } from "@/i18n/i18n";
import { AuthContext } from "./auth-context";
import { PersonalizationDialog } from "./personalization-dialog";
import { clearWalletData } from "./session/clear-wallet-data";
import { sessionWalletContext } from "./session/session-wallet-context";
import { SignInDialog, StandaloneSignIn } from "./session/sign-in-views";
import { useEmbeddedWalletSetup } from "./session/use-embedded-wallet-setup";
import { useSessionTokenBridge } from "./session/use-session-token-bridge";
import { useSessionWallet } from "./session/use-session-wallet";
import { useSignInFlow } from "./session/use-sign-in-flow";
import { useSignOut } from "./session/use-sign-out";
import { useWalletSelection } from "./session/use-wallet-selection";
import { useWalletSigners } from "./session/use-wallet-signers";
import { WalletModalContext } from "./wallet-modal-context";

/** Publishes the Privy session as Oren's auth, wallet and wallet-modal contexts. */
export function PrivySession({ children, onSignedIn }: { children: React.ReactNode; onSignedIn?: (openDeposit: boolean) => void }) {
  const t = useT();
  const { ready, authenticated, user, logout, getAccessToken, connectWallet, isModalOpen } = usePrivy();
  useSessionTokenBridge(authenticated, getAccessToken);
  const pathname = usePathname();
  const { selection, rememberSelection } = useWalletSelection();
  const [error, setError] = useState<string>();
  const [signingOut, setSigningOut] = useState(false);
  const actionLockRef = useRef(false);
  const flow = useSignInFlow({ ready, authenticated, user, pathname, onSignedIn, rememberSelection });
  const { linkEmail, linkWallet, linkTwitter } = useLinkAccount({
    // Closing the link window isn't an error; anything else (such as an account that
    // already belongs to another Oren user) is shown.
    onError: (code) => {
      if (code !== 'exited_link_flow') setError(t('walletAuth.linkError'));
    },
    onSuccess: () => setError(undefined),
  });
  const wallet = useSessionWallet({ ready, authenticated, user, signingOut, selection });
  const { account, address, active, isEmbedded } = wallet;
  const setup = useEmbeddedWalletSetup({
    ready, authenticated, user, signingOut, actionLockRef,
    hasLinkedWallet: wallet.hasLinkedWallet,
    currentUser: wallet.currentUser,
    automatic: !onSignedIn,
  });
  const { signers, signMessage } = useWalletSigners({ ready, authenticated, user, wallet });
  const { setVisible, setDepositOpen, setOnboardingUserId } = flow;
  const { signOut, busy } = useSignOut({
    logout, actionLockRef, setSigningOut, setError, setOnboardingUserId, setDepositOpen, setVisible,
    forgetAttempts: setup.forgetAttempts,
  });
  const open = useCallback(() => {
    setError(undefined);
    setVisible(true);
  }, [setError, setVisible]);
  const signInWithWallet = () => flow.login({ loginMethods: ['wallet'] });
  // Headless: straight to X, no Privy modal. A new X user becomes an Oren user on return.
  // Privy finishes the return itself once ready; a cancelled or refused X login lands in
  // onError, so the page can say so instead of silently showing Connect X again.
  const { initOAuth, loading: oauthLoading, state: oauthState } = useLoginWithOAuth({
    onError: () => setError(t('walletAuth.xSignInError')),
  });
  // A tap that came in before Privy was ready (replayed from the loading session) waits for
  // it. `xStarting` holds Connect X busy until the page leaves for X, or the start fails.
  const xQueued = useRef(false);
  const [xStarting, setXStarting] = useState(false);
  const startXSignIn = useCallback(() => {
    initOAuth({ provider: 'twitter' }).catch(() => {
      setXStarting(false);
      setError(t('walletAuth.xSignInError'));
    });
  }, [initOAuth, t]);
  const signInWithX = () => {
    setError(undefined);
    setXStarting(true);
    if (ready) startXSignIn();
    else xQueued.current = true;
  };
  useEffect(() => {
    if (!ready || !xQueued.current) return;
    xQueued.current = false;
    startXSignIn();
  }, [ready, startXSignIn]);

  // Wallet setup needs an email (see useEmbeddedWalletSetup), so an X-only account
  // waits on the person adding one, not on setup.
  const walletNeedsEmail = authenticated && !signingOut && !address && !user?.email?.address && !wallet.hasLinkedWallet;

  const walletContext = sessionWalletContext({
    ready, signingOut, address, publicKey: wallet.publicKey, active, signMessage, open, signOut,
  });

  return (
    <AuthContext.Provider
      value={{
        configured: true,
        ready,
        authenticated: authenticated && !signingOut,
        address,
        busy: busy || setup.pending,
        error: error || setup.error,
        open,
        signOut,
        getAccessToken,
        walletKind: address ? (isEmbedded ? 'embedded' : 'external') : undefined,
        walletConnected: Boolean(active),
        linkEmail,
        linkWallet,
        signInWithWallet,
        linkX: () => linkTwitter?.(),
        signInWithX,
        oauthPending: xStarting || oauthLoading || oauthState.status === 'loading',
        x: authenticated && !signingOut && user?.twitter
          ? {
              username: user.twitter.username ?? undefined,
              name: user.twitter.name ?? undefined,
              avatarUrl: user.twitter.profilePictureUrl ?? undefined,
            }
          : undefined,
        connectWallet,
        ...signers,
        userId: authenticated && !signingOut ? user?.id : undefined,
        email: user?.email?.address,
        walletPreparing:
          authenticated &&
          !address &&
          !error &&
          !setup.error &&
          !signingOut &&
          !walletNeedsEmail,
        walletNeedsEmail,
        signInOpen: flow.visible || Boolean(isModalOpen),
        depositOpen: flow.depositOpen && !flow.onboardingUserId,
        openDeposit: () => setDepositOpen(true),
        closeDeposit: () => setDepositOpen(false),
        wallets: account.linked.map((linked) => ({
          address: linked.address!,
          label: linked.walletClientType === 'privy' ? "Privy" : linked.walletClientType ?? "Wallet",
        })),
        selectWallet(next) {
          if (
            user &&
            next !== address &&
            account.linked.some((linked) => linked.address === next)
          ) {
            clearWalletData();
            rememberSelection({ userId: user.id, address: next });
          }
        },
        createWallet: setup.setupWallet,
      }}
    >
      <WalletContext.Provider value={walletContext}>
        <WalletModalContext.Provider
          value={{
            visible: flow.visible,
            setVisible: (next) => {
              if (next && authenticated) {
                // A trade's legacy connect request is wallet recovery, never account linking.
                if (!address) {
                  setDepositOpen(true);
                  void setup.setupWallet();
                }
                return;
              }
              setVisible(next);
            },
          }}
        >
          {children}
          {onSignedIn && !authenticated && (
            <StandaloneSignIn ready={ready} sendCode={flow.sendCode} loginWithCode={flow.loginWithCode} signInWithWallet={signInWithWallet} />
          )}
          <SignInDialog
            dialogRef={flow.dialog}
            visible={flow.visible}
            onClose={() => setVisible(false)}
            ready={ready}
            sendCode={flow.sendCode}
            loginWithCode={flow.loginWithCode}
            signInWithWallet={signInWithWallet}
          />
          {flow.onboardingUserId && authenticated && !signingOut && !flow.visible && flow.inApp &&
            user?.id === flow.onboardingUserId && (
              <PersonalizationDialog
                key={flow.onboardingUserId}
                getAccessToken={getAccessToken}
                onFinish={() => setOnboardingUserId(undefined)}
              />
            )}
        </WalletModalContext.Provider>
      </WalletContext.Provider>
    </AuthContext.Provider>
  );
}
