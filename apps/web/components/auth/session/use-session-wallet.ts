import type { User } from "@privy-io/react-auth";
import { type PrivyStandardWallet, useStandardWallets, useWallets } from "@privy-io/react-auth/solana";
import { PublicKey } from "@solana/web3.js";
import { useEffect, useLayoutEffect, useRef } from "react";
import { forgetSnapshots } from "@/services/private-balance/snapshot-store";
import { resolveSolanaAccount, resolveSolanaWallet, type WalletSelection } from "@/services/wallet-selection";
import { useWalletStore } from "@/store";
import { clearWalletData } from "./clear-wallet-data";

type SessionWalletInput = {
  ready: boolean;
  authenticated: boolean;
  user: User | null;
  signingOut: boolean;
  selection: WalletSelection | undefined;
};

/**
 * Resolves the signed-in account's active Solana wallet and keeps the wallet
 * store, caches and private balance snapshots in step with it. The refs hold
 * the latest identity so async signers can tell when it changed under them.
 */
export function useSessionWallet({ ready, authenticated, user, signingOut, selection }: SessionWalletInput) {
  const { wallets } = useWallets();
  const { wallets: standardWallets } = useStandardWallets();
  const embeddedSigner = standardWallets.find(
    (wallet): wallet is PrivyStandardWallet =>
      wallet.name === "Privy" && "isPrivyWallet" in wallet &&
      wallet.isPrivyWallet === true && "solana:signMessage" in wallet.features,
  );
  const currentUser = useRef<string | undefined>(undefined);
  const currentAddress = useRef<string | undefined>(undefined);
  const currentSignerAddress = useRef<string | undefined>(undefined);
  const account = resolveSolanaAccount(user, selection);
  const isEmbedded = account.active?.walletClientType === 'privy';
  const hasLinkedWallet = account.linked.length > 0;
  const { active: availableWallet } = resolveSolanaWallet(
    wallets,
    user,
    account.active?.address && user
      ? { userId: user.id, address: account.active.address }
      : undefined,
  );
  // Browser signers are optional for legacy message proofs. Server trades use
  // the authenticated embedded account without waiting for signer discovery.
  const active = ready && authenticated && !signingOut ? availableWallet : undefined;
  const address = ready && authenticated && !signingOut ? account.active?.address : undefined;
  const publicKey = address ? new PublicKey(address) : null;
  const adapterName = address ? (isEmbedded ? "Privy" : active?.standardWallet?.name ?? account.active?.walletClientType ?? "Wallet") : undefined;
  const identity = `${authenticated && !signingOut ? (user?.id ?? "") : ""}:${address ?? ""}`;

  useLayoutEffect(() => {
    currentUser.current = authenticated && !signingOut ? user?.id : undefined;
    currentAddress.current = ready && authenticated && !signingOut ? address : undefined;
    currentSignerAddress.current = active?.address;
  }, [ready, authenticated, signingOut, user?.id, address, active]);

  useLayoutEffect(() => {
    clearWalletData();
    return clearWalletData;
  }, [identity]);

  // Signed out, here or anywhere else: delete the sealed private balance
  // snapshots kept on this device. Runs after the worker has ended above.
  useEffect(() => {
    if (ready && !authenticated) forgetSnapshots();
  }, [ready, authenticated]);

  useLayoutEffect(() => {
    useWalletStore.getState().setWalletState({
      address,
      connected: Boolean(address),
      connecting: !ready,
      adapterName,
    });
  }, [identity, address, ready, adapterName]);

  return {
    account,
    isEmbedded,
    hasLinkedWallet,
    active,
    address,
    publicKey,
    embeddedSigner,
    currentUser,
    currentAddress,
    currentSignerAddress,
  };
}

export type SessionWallet = ReturnType<typeof useSessionWallet>;
