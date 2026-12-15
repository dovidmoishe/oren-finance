import type { useSignMessage } from "@privy-io/react-auth/solana";
import type { PublicKey } from "@solana/web3.js";
import type { WalletContextState } from "@/components/auth/wallet-context";
import { createPrivySigner } from "@/services/privy-signer";
import { useWalletStore } from "@/store";
import type { SessionWallet } from "./use-session-wallet";

const REVIEW_IN_OREN = "Review and confirm this trade in Oren before submission.";

type SessionWalletContextInput = {
  ready: boolean;
  signingOut: boolean;
  address: string | undefined;
  publicKey: PublicKey | null;
  active: SessionWallet["active"];
  signMessage: ReturnType<typeof useSignMessage>["signMessage"];
  open: () => void;
  signOut: () => Promise<void>;
};

/**
 * Compatibility boundary for existing trade screens; Privy owns the signer.
 * Transactions are never signed through it: trades are reviewed in Oren.
 */
export function sessionWalletContext({
  ready, signingOut, address, publicKey, active, signMessage, open, signOut,
}: SessionWalletContextInput): WalletContextState {
  return {
    autoConnect: false,
    wallets: [],
    wallet: null,
    publicKey,
    connected: Boolean(address),
    connecting: !ready,
    disconnecting: signingOut,
    select() {},
    async connect() {
      open();
    },
    disconnect: signOut,
    ...createPrivySigner({
      wallet: active,
      getAddress: () => useWalletStore.getState().address,
      async signTransaction() {
        throw new Error(REVIEW_IN_OREN);
      },
      signMessage,
    }),
    async sendTransaction() {
      throw new Error(REVIEW_IN_OREN);
    },
    signTransaction: undefined,
    signAllTransactions: undefined,
    signIn: undefined,
  };
}
