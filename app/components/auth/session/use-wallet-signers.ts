import { type User, useAuthorizationSignature, useSigners } from "@privy-io/react-auth";
import { useSignMessage, useSignTransaction } from "@privy-io/react-auth/solana";
import { PublicKey } from "@solana/web3.js";
import { useT } from "@/i18n/i18n";
import { getApprovalAuthorizationRequest } from "@/services/approval-service";
import { signExternalApproval } from "@/services/external-approval";
import { PRIVATE_ACCOUNT_MESSAGE } from "@/services/private-balance/protocol";
import { walletSessionIsCurrent } from "@/services/wallet-session";
import type { OrenAuth } from "../auth-context";
import type { SessionWallet } from "./use-session-wallet";

type WalletSignersInput = {
  ready: boolean;
  authenticated: boolean;
  user: User | null;
  wallet: SessionWallet;
};

type Signers = Pick<OrenAuth, "authorizeTrade" | "addTradeSigner" | "removeTradeSigners" | "signTradePermission" | "signPrivateAccountMessage">;

/**
 * Every signature the session asks the wallet for. Each one checks the active
 * account before asking and again after, so a signature that comes back after
 * the account or wallet changed is discarded.
 */
export function useWalletSigners({ ready, authenticated, user, wallet }: WalletSignersInput) {
  const t = useT();
  const { generateAuthorizationSignature } = useAuthorizationSignature();
  const { addSigners, removeSigners } = useSigners();
  const { signMessage } = useSignMessage();
  const { signTransaction } = useSignTransaction();
  const { account, isEmbedded, active, address, embeddedSigner, currentUser, currentAddress, currentSignerAddress } = wallet;

  const signers: Signers = {
    async authorizeTrade(id, token) {
      const current = walletSessionIsCurrent();
      const userId = currentUser.current;
      const valid = () => current() && currentUser.current === userId && currentAddress.current === address &&
        (isEmbedded || currentSignerAddress.current === address);
      if (address && !isEmbedded && !currentSignerAddress.current)
        throw new Error(t('walletAuth.reconnectDetail'));
      if (!ready || !authenticated || !address || !valid())
        throw new Error("Sign in before approving a trade.");
      const request = await getApprovalAuthorizationRequest(id, token);
      if (!valid())
        throw new Error("Your account changed. Review the trade again.");
      if ('signingMode' in request && request.signingMode === 'external') {
        if (isEmbedded || !active || active.address !== address)
          throw new Error(t('walletAuth.reconnectDetail'));
        return signExternalApproval(request, id, address, valid, async transaction => {
          const result = await signTransaction({ transaction, wallet: active, chain: 'solana:mainnet' });
          return result.signedTransaction;
        });
      }
      if (!isEmbedded || !('version' in request))
        throw new Error('This approval does not match your selected wallet.');
      const { signature } = await generateAuthorizationSignature(request);
      if (!valid())
        throw new Error("Your account changed. Review the trade again.");
      return signature;
    },
    async addTradeSigner(walletAddress, signerId, policyId) {
      const userId = currentUser.current;
      if (!ready || !authenticated || !isEmbedded || !userId || walletAddress !== address || walletAddress !== currentAddress.current)
        throw new Error(
          "Sign in with the exact embedded wallet to grant trading.",
        );
      await addSigners({
        address: walletAddress,
        signers: [{ signerId, policyIds: [policyId] }],
      });
      if (currentUser.current !== userId || currentAddress.current !== walletAddress)
        throw new Error(
          "Your account changed. Check the wallet signer state.",
        );
    },
    async signTradePermission(walletAddress, message) {
      const current = walletSessionIsCurrent();
      const userId = currentUser.current;
      if (!ready || !authenticated || !isEmbedded || !userId || userId !== user?.id ||
          walletAddress !== address || walletAddress !== currentAddress.current ||
          !message.startsWith("Oren chat trading permission\n") || message.length > 4096)
        throw new Error("Review chat trading with your active wallet.");
      const bytes = new TextEncoder().encode(message);
      const signerAccount = embeddedSigner?.accounts.find(
        (signer) => signer.address === walletAddress,
      );
      // This SDK gates its account list on legacy (Ethereum) readiness.
      // For an empty list, public account metadata can come from the
      // authenticated, selected embedded account instead. Privy still
      // recovers that exact wallet and requires its owner confirmation.
      const messageAccount = signerAccount ?? (
        embeddedSigner?.accounts.length === 0 && account.active?.address === walletAddress
          ? { address: walletAddress, publicKey: new PublicKey(walletAddress).toBytes(),
              chains: ["solana:mainnet"] as const,
              features: ["solana:signMessage"] as const }
          : undefined
      );
      // Linked account identity can restore before the connected-wallet
      // adapter. The Wallet Standard feature retains Privy's internal
      // method receiver, recovery flow and confirmation UI.
      let result: { signature: Uint8Array };
      if (active?.address === walletAddress) {
        result = await signMessage({ message: bytes, wallet: active });
      } else if (embeddedSigner && messageAccount) {
        const [signed] = await embeddedSigner.features["solana:signMessage"].signMessage({ account: messageAccount, message: bytes });
        if (!signed) throw new Error("Your wallet did not return a permission signature. Review permission again.");
        result = signed;
      } else {
        throw new Error("Your wallet is still restoring. Wait a moment, then review permission again.");
      }
      if (!current() || currentUser.current !== userId || currentAddress.current !== walletAddress)
        throw new Error("Your wallet changed. Review the permission again.");
      return btoa(String.fromCharCode(...result.signature));
    },
    async signPrivateAccountMessage(walletAddress) {
      const current = walletSessionIsCurrent();
      const userId = currentUser.current;
      if (!ready || !authenticated || !userId || userId !== user?.id ||
          walletAddress !== address || walletAddress !== currentAddress.current)
        throw new Error("Open your private balance with your active wallet.");
      // The signature over this exact text is the private balance's key,
      // so this method signs nothing else and takes no message from callers.
      const bytes = new TextEncoder().encode(PRIVATE_ACCOUNT_MESSAGE);
      const signerAccount = isEmbedded
        ? embeddedSigner?.accounts.find((signer) => signer.address === walletAddress)
        : undefined;
      // Same restore handling as signTradePermission: the linked embedded
      // account can be known before Privy lists it on the signer.
      const messageAccount = signerAccount ?? (
        isEmbedded && embeddedSigner?.accounts.length === 0 && account.active?.address === walletAddress
          ? { address: walletAddress, publicKey: new PublicKey(walletAddress).toBytes(),
              chains: ["solana:mainnet"] as const,
              features: ["solana:signMessage"] as const }
          : undefined
      );
      let result: { signature: Uint8Array };
      if (active?.address === walletAddress) {
        result = await signMessage({ message: bytes, wallet: active });
      } else if (embeddedSigner && messageAccount) {
        const [signed] = await embeddedSigner.features["solana:signMessage"].signMessage({ account: messageAccount, message: bytes });
        if (!signed) throw new Error("Your wallet did not return a signature. Try again.");
        result = signed;
      } else {
        throw new Error(isEmbedded
          ? "Your wallet is still restoring. Wait a moment, then try again."
          : t('walletAuth.reconnectDetail'));
      }
      if (!current() || currentUser.current !== userId || currentAddress.current !== walletAddress) {
        result.signature.fill(0);
        throw new Error("Your wallet changed. Open your private balance again.");
      }
      if (result.signature.length !== 64) {
        result.signature.fill(0);
        throw new Error("This wallet can't open a private balance.");
      }
      return result.signature;
    },
    async removeTradeSigners(walletAddress) {
      const userId = currentUser.current;
      if (!ready || !authenticated || !isEmbedded || !userId || walletAddress !== address || walletAddress !== currentAddress.current)
        throw new Error(
          "Sign in with the exact embedded wallet to revoke trading.",
        );
      await removeSigners({ address: walletAddress });
      if (currentUser.current !== userId || currentAddress.current !== walletAddress)
        throw new Error(
          "Your account changed. Check the wallet signer state.",
        );
    },
  };
  return { signers, signMessage };
}
