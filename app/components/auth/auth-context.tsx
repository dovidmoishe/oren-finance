"use client";

import { createContext, useContext } from "react";
import type { TradeAuthorization } from "@/services/approval-service";

export interface OrenAuth {
  configured: boolean;
  ready: boolean;
  authenticated: boolean;
  address?: string;
  wallets: { address: string; label: string }[];
  error?: string;
  /** Catalog key set when sign-in could not load after one reload. */
  restoreError?: string;
  /** Privy loaded, but it did not become ready before the restore window. */
  restoreTimedOut?: boolean;
  busy: boolean;
  userId?: string;
  email?: string;
  walletKind?: 'embedded' | 'external';
  walletConnected?: boolean;
  linkEmail: () => void;
  linkWallet: () => void;
  /** Opens Privy's wallet sign-in directly (Phantom, Solflare and others). */
  signInWithWallet: () => void;
  /** Sends the user to X to link their account; Privy brings them back to this page. */
  linkX: () => void;
  /**
   * Signs in (or signs up) with X alone: no Oren account first. Privy sends the visitor to
   * X and brings them back to this page signed in, with X linked. They can add an email later.
   */
  signInWithX: () => void;
  /** Sending the visitor to X, or finishing their return from it. */
  oauthPending?: boolean;
  /** The X account linked in Privy, if any. */
  x?: { username?: string; name?: string; avatarUrl?: string };
  connectWallet: () => void;
  walletPreparing: boolean;
  /**
   * Signed in without an email or a linked wallet, as an X-only sign-up: Oren creates
   * the embedded wallet only for an email account, so `linkEmail` comes first.
   */
  walletNeedsEmail?: boolean;
  /** Oren's sign-in dialog or a Privy window (login, link email) is showing. */
  signInOpen?: boolean;
  depositOpen: boolean;
  openDeposit: () => void;
  closeDeposit: () => void;
  open: () => void;
  /** Starts downloading sign-in ahead of a likely click (hover, focus, touch). */
  prefetch?: () => void;
  signOut: () => Promise<void>;
  selectWallet: (address: string) => void;
  createWallet: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  authorizeTrade: (id: string, token: string | null) => Promise<TradeAuthorization>;
  signTradePermission: (wallet: string, message: string) => Promise<string>;
  /**
   * Asks the wallet to sign the fixed text that opens its private balance.
   * The 64-byte signature is that balance's key: pass it straight to the
   * private balance worker and keep no copy.
   */
  signPrivateAccountMessage: (wallet: string) => Promise<Uint8Array>;
  addTradeSigner: (
    wallet: string,
    signerId: string,
    policyId: string,
  ) => Promise<void>;
  removeTradeSigners: (wallet: string) => Promise<void>;
}

export const AuthContext = createContext<OrenAuth>({
  configured: false,
  ready: true,
  authenticated: false,
  wallets: [],
  linkEmail() {},
  linkWallet() {},
  signInWithWallet() {},
  linkX() {},
  signInWithX() {},
  connectWallet() {},
  busy: false,
  walletPreparing: false,
  depositOpen: false,
  openDeposit() {},
  closeDeposit() {},
  open() {},
  async signOut() {},
  selectWallet() {},
  async createWallet() {},
  async getAccessToken() {
    return null;
  },
  async authorizeTrade() {
    throw new Error("Sign in before approving a trade.");
  },
  async addTradeSigner() {
    throw new Error("Sign in before granting a trade signer.");
  },
  async signTradePermission() {
    throw new Error("Sign in before authorizing chat trading.");
  },
  async signPrivateAccountMessage() {
    throw new Error("Sign in before opening your private balance.");
  },
  async removeTradeSigners() {
    throw new Error("Sign in before removing trade signers.");
  },
});
export const useOrenAuth = () => useContext(AuthContext);
