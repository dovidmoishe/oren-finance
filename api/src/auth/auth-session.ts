import { ForbiddenException } from '@nestjs/common';
import type { PrivyClient } from '@privy-io/node';

export type PrivyUser = Awaited<
  ReturnType<ReturnType<PrivyClient['users']>['_get']>
>;

/** A verified access token. Routes marked `@SessionOnly()` get only this. */
export interface SessionClaims {
  readonly userId: string;
  /** The raw Privy access token, needed to forward a signing request. Never log it. */
  readonly token: string;
}

/** An X account linked to the Oren account through Privy. */
export interface LinkedXAccount {
  /** X's stable user id. */
  subject: string;
  username?: string;
  name?: string;
  pictureUrl?: string;
}

/**
 * The caller the global `SessionGuard` verified, with their Privy user loaded once
 * per request. Ownership checks read it instead of anything the client sent.
 */
export class AuthSession implements SessionClaims {
  constructor(
    readonly userId: string,
    readonly token: string,
    readonly user: PrivyUser,
  ) {}

  /** Every Solana wallet linked to this account, embedded and external. */
  get wallets(): string[] {
    return this.user.linked_accounts.flatMap((account) =>
      account.type === 'wallet' && account.chain_type === 'solana'
        ? [account.address]
        : [],
    );
  }

  ownsWallet(wallet: string): boolean {
    return this.wallets.includes(wallet);
  }

  /** Throws 403 unless `wallet` is linked to the signed-in account. */
  requireWallet(wallet: string): string {
    if (!this.ownsWallet(wallet))
      throw new ForbiddenException('Wallet is not linked to this account');
    return wallet;
  }

  /**
   * The X account linked in Privy, read server-side so a client cannot claim someone
   * else's handle. Undefined until X is linked.
   */
  get xAccount(): LinkedXAccount | undefined {
    const account = this.user.linked_accounts.find(
      (item) => item.type === 'twitter_oauth',
    );
    if (account?.type !== 'twitter_oauth' || !account.subject) return undefined;
    return {
      subject: account.subject,
      username: account.username ?? undefined,
      name: account.name ?? undefined,
      pictureUrl: account.profile_picture_url ?? undefined,
    };
  }

  get email(): string | undefined {
    return emailFromPrivyUser(this.user);
  }

  get emailVerified(): boolean {
    const email = this.email?.toLowerCase();
    return Boolean(
      email &&
      this.user.linked_accounts.some(
        (account) =>
          account.type === 'email' &&
          account.verified_at > 0 &&
          account.address.toLowerCase() === email,
      ),
    );
  }

  /** The account identity used by `/me/*` routes. */
  account(): {
    userId: string;
    email?: string;
    emailVerified: boolean;
    solanaWallets: string[];
  } {
    return {
      userId: this.userId,
      email: this.email,
      emailVerified: this.emailVerified,
      solanaWallets: this.wallets,
    };
  }

  /** Research and feedback identity: the wallet must belong to this account. */
  research(wallet: string): {
    userId: string;
    walletAddress: string;
    email?: string;
  } {
    this.requireWallet(wallet);
    return { userId: this.userId, walletAddress: wallet, email: this.email };
  }
}

export function emailFromPrivyUser(user: unknown): string | undefined {
  if (!user || typeof user !== 'object') return undefined;
  // Privy's user type does not expose a top-level email; read it defensively.
  const record = user as {
    email?: { address?: unknown };
    linked_accounts?: unknown;
  };
  const direct = record.email?.address;
  if (typeof direct === 'string' && direct.includes('@')) return direct.trim();
  if (!Array.isArray(record.linked_accounts)) return undefined;
  for (const account of record.linked_accounts as unknown[]) {
    if (!account || typeof account !== 'object') continue;
    const linked = account as { type?: unknown; address?: unknown };
    if (
      linked.type === 'email' &&
      typeof linked.address === 'string' &&
      linked.address.includes('@')
    ) {
      return linked.address.trim();
    }
  }
  return undefined;
}
