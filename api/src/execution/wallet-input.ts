import bs58 from 'bs58';
import { InvalidWalletAddressError } from '../common/errors/provider.errors';

/** A trimmed base58 Solana address of 32 bytes, or InvalidWalletAddressError. */
export function assertWallet(wallet: string): string {
  if (!wallet?.trim()) {
    throw new InvalidWalletAddressError('wallet is required');
  }
  let bytes: Uint8Array;
  try {
    bytes = bs58.decode(wallet.trim());
  } catch {
    // bs58 throws on non-alphabet characters; that is an invalid address.
    throw new InvalidWalletAddressError();
  }
  if (bytes.length !== 32) throw new InvalidWalletAddressError();
  return wallet.trim();
}
