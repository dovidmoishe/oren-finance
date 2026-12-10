import type { OrenAuth } from "@/components/auth/auth-context";
import type { PublishedSession } from "@/components/auth/privy-auth";
import { loadPrivyAuth } from "@/components/auth/privy-module";
import type { WalletContextState } from "@/components/auth/wallet-context";
import type { WalletModalContextState } from "@/components/auth/wallet-modal-context";

const REVIEW_IN_OREN =
  "Review and confirm this trade in Oren before submission.";

/** Matches what `PrivySession` provides while signed out or not ready. */
export function signedOutWallet(
  connecting: boolean,
  connect: () => void,
): WalletContextState {
  return {
    autoConnect: false,
    wallets: [],
    wallet: null,
    publicKey: null,
    connected: false,
    connecting,
    disconnecting: false,
    select() {},
    async connect() {
      connect();
    },
    async disconnect() {},
    async sendTransaction() {
      throw new Error(REVIEW_IN_OREN);
    },
    signTransaction: undefined,
    signAllTransactions: undefined,
    signMessage: undefined,
    signIn: undefined,
  };
}

export type AuthRequest = "signIn" | "deposit";

/** Auth while Privy loads: not ready, signed out, with sign-in/deposit requests queued. */
export function createLoadingSession(start: (request: AuthRequest) => void) {
  const queued = { signIn: false, walletSignIn: false, xSignIn: false, deposit: false };
  const signIn = () => {
    start("signIn");
    queued.signIn = true;
  };
  // Wallet-only sign-in is remembered apart from the email sign-in.
  const walletSignIn = () => {
    signIn();
    queued.walletSignIn = true;
  };
  // The X card asks for X sign-in; remember that, not just "sign in".
  const xSignIn = () => {
    signIn();
    queued.xSignIn = true;
  };
  const auth: OrenAuth = {
    configured: true,
    ready: false,
    authenticated: false,
    wallets: [],
    linkEmail() {},
    linkWallet() {},
    signInWithWallet: walletSignIn,
    linkX: signIn,
    signInWithX: xSignIn,
    connectWallet() {},
    busy: false,
    walletPreparing: false,
    depositOpen: false,
    openDeposit() {
      start("deposit");
      queued.deposit = true;
    },
    closeDeposit() {
      queued.deposit = false;
    },
    open: signIn,
    prefetch() {
      void loadPrivyAuth();
    },
    async signOut() {},
    selectWallet() {},
    async createWallet() {},
    async getAccessToken() {
      return null;
    },
    async authorizeTrade() {
      throw new Error("Sign in before approving a trade.");
    },
    async signTradePermission() {
      throw new Error("Sign in before authorizing chat trading.");
    },
    async signPrivateAccountMessage() {
      throw new Error("Sign in before opening your private balance.");
    },
    async addTradeSigner() {
      throw new Error("Sign in before granting a trade signer.");
    },
    async removeTradeSigners() {
      throw new Error("Sign in before removing trade signers.");
    },
  };
  const modal: WalletModalContextState = {
    visible: false,
    setVisible(next) {
      if (next) signIn();
    },
  };
  /** Replays queued requests into the loaded session, once. */
  function replay(session: PublishedSession) {
    const { signIn: wantsSignIn, walletSignIn: wantsWallet, xSignIn: wantsX, deposit } = queued;
    queued.signIn = false;
    queued.walletSignIn = false;
    queued.xSignIn = false;
    queued.deposit = false;
    if (wantsX) session.auth.signInWithX();
    else if (wantsWallet) session.auth.signInWithWallet();
    else if (wantsSignIn) session.auth.open();
    if (deposit) session.auth.openDeposit();
  }
  /** Forgets a sign-in whose waiting notice was closed. Privy keeps loading. */
  function cancelSignIn() {
    queued.signIn = false;
    queued.walletSignIn = false;
    queued.xSignIn = false;
  }
  return {
    auth,
    wallet: signedOutWallet(true, signIn),
    idleWallet: signedOutWallet(false, signIn),
    modal,
    replay,
    cancelSignIn,
  };
}
