import { assertFinancialExecutionEnabled } from '../config/deployment';
import {
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrivyClient } from '@privy-io/node';
import {
  sponsoredRequestBody,
  SPONSORED_SOLANA_CHAIN,
} from '../execution/gas-sponsorship';
import { assertSignatureFormat } from '../execution/onchain-transaction';
import {
  AuthSession,
  emailFromPrivyUser,
  type PrivyUser,
  type SessionClaims,
} from './auth-session';

/**
 * What callers pass to prove who they are: the raw `Authorization` header (raw
 * Express routes, MCP), or the session the global `SessionGuard` already verified.
 * A verified session is reused as is, so a request hits Privy once.
 */
export type AuthCredentials = string | undefined | SessionClaims;

function bearerToken(authorization: string | undefined): string {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  if (!match) throw new UnauthorizedException('Authentication required');
  return match[1];
}

/** Verifies both the session and the wallet's current association with that user. */
export class PrivyWalletAuth {
  private readonly logger = new Logger(PrivyWalletAuth.name);
  private readonly client?: PrivyClient;

  constructor(
    private readonly appId?: string,
    private readonly appSecret?: string,
  ) {
    if (appId && appSecret) this.client = new PrivyClient({ appId, appSecret });
  }

  /** Verifies the bearer token and loads the Privy user: the global guard's check. */
  async authenticate(authorization: string | undefined): Promise<AuthSession> {
    const claims = await this.verifyToken(authorization);
    return new AuthSession(
      claims.userId,
      claims.token,
      await this.loadUser(claims.userId),
    );
  }

  /** Verifies the bearer token only, without loading the user. */
  async verifyToken(authorization: string | undefined): Promise<SessionClaims> {
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    const token = bearerToken(authorization);
    try {
      const claims = await this.client.utils().auth().verifyAccessToken(token);
      return { userId: claims.user_id, token };
    } catch {
      // Any verification failure (bad signature, expired, wrong app) is a 401.
      throw new UnauthorizedException('Invalid or expired session');
    }
  }

  private async loadUser(userId: string): Promise<PrivyUser> {
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    try {
      return await this.client.users()._get(userId);
    } catch (error) {
      this.logger.warn(
        `Privy user lookup failed: type=${error instanceof Error ? error.name : 'unknown'}`,
      );
      throw new ServiceUnavailableException(
        'Unable to verify wallet ownership',
      );
    }
  }

  private async verifiedUser(
    credentials: AuthCredentials,
  ): Promise<{ userId: string; user: PrivyUser }> {
    if (credentials instanceof AuthSession)
      return { userId: credentials.userId, user: credentials.user };
    const claims =
      typeof credentials === 'object'
        ? credentials
        : await this.verifyToken(credentials);
    return { userId: claims.userId, user: await this.loadUser(claims.userId) };
  }

  /**
   * Verifies the session only, without loading the user. For routes that carry
   * no wallet and run many times a minute, such as the private balance forwarder.
   */
  async requireSession(credentials: AuthCredentials): Promise<string> {
    if (typeof credentials === 'object') return credentials.userId;
    return (await this.verifyToken(credentials)).userId;
  }

  async requireWallet(
    authorization: AuthCredentials,
    wallet: string,
  ): Promise<string> {
    const { userId, user } = await this.verifiedUser(authorization);
    if (
      !user.linked_accounts.some(
        (account) =>
          account.type === 'wallet' &&
          account.chain_type === 'solana' &&
          account.address === wallet,
      )
    )
      throw new ForbiddenException('Wallet is not linked to this account');
    return userId;
  }

  /**
   * `requireWallet` plus the user's linked X account, in one Privy read: the wallet must
   * be linked to the signed-in user; `x` is their X account, when there is one.
   */
  async requireWalletWithX(
    authorization: AuthCredentials,
    wallet: string,
  ): Promise<{
    userId: string;
    x?: {
      subject: string;
      username?: string;
      name?: string;
      pictureUrl?: string;
    };
  }> {
    const { userId, user } = await this.verifiedUser(authorization);
    if (
      !user.linked_accounts.some(
        (account) =>
          account.type === 'wallet' &&
          account.chain_type === 'solana' &&
          account.address === wallet,
      )
    )
      throw new ForbiddenException('Wallet is not linked to this account');
    const account = user.linked_accounts.find(
      (item) => item.type === 'twitter_oauth',
    );
    if (!account || account.type !== 'twitter_oauth' || !account.subject)
      return { userId };
    return {
      userId,
      x: {
        subject: account.subject,
        username: account.username ?? undefined,
        name: account.name ?? undefined,
        pictureUrl: account.profile_picture_url ?? undefined,
      },
    };
  }

  async requireResearchIdentity(
    authorization: AuthCredentials,
    wallet: string,
  ) {
    const { userId, user } = await this.verifiedUser(authorization);
    const linked = user.linked_accounts.some(
      (account) =>
        account.type === 'wallet' &&
        account.chain_type === 'solana' &&
        account.address === wallet,
    );
    if (!linked)
      throw new ForbiddenException('Wallet is not linked to this account');
    return { userId, walletAddress: wallet, email: emailFromPrivyUser(user) };
  }

  async requireAccountIdentity(authorization: AuthCredentials) {
    const { userId, user } = await this.verifiedUser(authorization);
    const email = emailFromPrivyUser(user);
    const emailVerified = Boolean(
      email &&
      user.linked_accounts.some(
        (account) =>
          account.type === 'email' &&
          account.verified_at > 0 &&
          account.address.toLowerCase() === email.toLowerCase(),
      ),
    );
    // Linked Solana wallets, so confirmed trades can be matched to the account.
    const solanaWallets = user.linked_accounts.flatMap((account) =>
      account.type === 'wallet' && account.chain_type === 'solana'
        ? [account.address]
        : [],
    );
    return { userId, email, emailVerified, solanaWallets };
  }

  async getNotificationIdentity(
    userId: string,
    preferredWallet?: string | null,
    includeWallet = true,
  ) {
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    const user = await this.client.users()._get(userId);
    const email = user.linked_accounts.find(
      (account) =>
        account.type === 'email' &&
        account.verified_at > 0 &&
        account.address.includes('@'),
    );
    const wallets = user.linked_accounts
      .flatMap((account) => {
        if (account.type !== 'wallet' || account.chain_type !== 'solana')
          return [];
        return [
          {
            id: 'id' in account ? account.id : undefined,
            embedded: account.wallet_client_type === 'privy',
            address: account.address,
            verified: account.first_verified_at ?? account.verified_at,
          },
        ];
      })
      .sort(
        (a, b) => a.verified - b.verified || a.address.localeCompare(b.address),
      );
    const linked = preferredWallet
      ? wallets.find((wallet) => wallet.address === preferredWallet)
      : wallets[0];
    let wallet: string | undefined;
    if (linked && includeWallet) {
      if (linked.embedded) {
        if (!linked.id)
          throw new ServiceUnavailableException(
            'Unable to verify brief wallet',
          );
        const owned = await this.client.wallets().get(linked.id);
        if (owned.chain_type !== 'solana' || owned.address !== linked.address)
          throw new ServiceUnavailableException(
            'Unable to verify brief wallet',
          );
      }
      wallet = linked.address;
    }
    return {
      email: email?.type === 'email' ? email.address.trim() : undefined,
      wallet,
    };
  }

  async requireMcpUser(authorization: AuthCredentials): Promise<string> {
    return (await this.verifiedUser(authorization)).userId;
  }

  /**
   * Best-effort session identity for feature allowlists. A missing or invalid
   * token returns undefined so public agent chat keeps working.
   */
  async tryIdentify(
    authorization: string | undefined,
  ): Promise<{ userId: string; email?: string } | undefined> {
    if (!authorization?.trim()) return undefined;
    try {
      const { userId, user } = await this.verifiedUser(authorization);
      const email = emailFromPrivyUser(user);
      return email ? { userId, email } : { userId };
    } catch (error) {
      // A missing or bad token is an anonymous caller, by design.
      if (error instanceof UnauthorizedException) return undefined;
      // Privy being down also falls back to anonymous (allowlisted features stay
      // off), but it is an outage, not a caller mistake, so it is logged.
      this.logger.warn(
        `Optional session check failed; treating caller as anonymous: type=${error instanceof Error ? error.name : 'unknown'}`,
      );
      return undefined;
    }
  }

  /** Browser OTP session identity for OAuth consent; never returns the token. */
  async requireMcpIdentity(authorization: AuthCredentials) {
    const { userId, user } = await this.verifiedUser(authorization);
    return this.embeddedWalletOf(userId, user);
  }

  /**
   * The account's embedded Solana wallet, checked against Privy's wallet
   * record, with the account's email. For callers that know only the user id,
   * such as a linked Telegram chat.
   */
  async requireEmbeddedWallet(userId: string) {
    const user = await this.loadUser(userId);
    const owned = await this.embeddedWalletOf(userId, user);
    return { ...owned, email: emailFromPrivyUser(user) };
  }

  private async embeddedWalletOf(userId: string, user: PrivyUser) {
    const account = user.linked_accounts.find(
      (item) =>
        item.type === 'wallet' &&
        item.chain_type === 'solana' &&
        item.wallet_client_type === 'privy' &&
        'id' in item &&
        Boolean(item.id),
    );
    if (
      !account ||
      account.type !== 'wallet' ||
      !('id' in account) ||
      !account.id
    )
      throw new ForbiddenException('An embedded Solana wallet is required');
    const wallet = await this.client!.wallets()
      .get(account.id)
      .catch(() => {
        throw new ServiceUnavailableException(
          'Unable to verify wallet ownership',
        );
      });
    if (wallet.chain_type !== 'solana' || wallet.address !== account.address)
      throw new ForbiddenException('Wallet ownership could not be verified');
    return { userId, walletId: account.id, wallet: wallet.address };
  }

  /** Recheck the exact wallet linked at consent on every MCP resource request. */
  async verifyMcpWallet(userId: string, walletId: string, wallet: string) {
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    const user = await this.client
      .users()
      ._get(userId)
      .catch(() => {
        throw new ServiceUnavailableException(
          'Unable to verify wallet ownership',
        );
      });
    const linked = user.linked_accounts.some(
      (account) =>
        account.type === 'wallet' &&
        account.chain_type === 'solana' &&
        account.wallet_client_type === 'privy' &&
        account.address === wallet &&
        'id' in account &&
        account.id === walletId,
    );
    if (!linked) throw new ForbiddenException('Wallet is no longer linked');
    const owned = await this.client
      .wallets()
      .get(walletId)
      .catch(() => {
        throw new ServiceUnavailableException(
          'Unable to verify wallet ownership',
        );
      });
    if (owned.chain_type !== 'solana' || owned.address !== wallet)
      throw new ForbiddenException('Wallet ownership could not be verified');
  }

  /** Identity for reviewed approvals. External keys never enter Privy's signing API. */
  async requireApprovalWallet(authorization: AuthCredentials, wallet: string) {
    const { userId, user } = await this.verifiedUser(authorization);
    const account = user.linked_accounts.find(
      (item) =>
        item.type === 'wallet' &&
        item.chain_type === 'solana' &&
        item.address === wallet,
    );
    if (!account || account.type !== 'wallet')
      throw new ForbiddenException('Wallet is not linked to this account');
    if (account.wallet_client_type !== 'privy') {
      // Namespaced identity fits the existing durable approval schema. It is
      // never a Privy wallet id and cannot be used for delegated signing.
      return {
        userId,
        walletId: `external:${wallet}`,
        signingMode: 'external' as const,
      };
    }
    if (!('id' in account) || !account.id)
      throw new ForbiddenException(
        'This wallet is not available for server-side signing',
      );
    await this.verifyEmbeddedAddress(account.id, wallet);
    return { userId, walletId: account.id, signingMode: 'privy' as const };
  }

  async requireSigner(authorization: AuthCredentials, wallet: string) {
    const { userId, user } = await this.verifiedUser(authorization);
    const account = user.linked_accounts.find(
      (item) =>
        item.type === 'wallet' &&
        item.chain_type === 'solana' &&
        item.address === wallet,
    );
    if (
      !account ||
      account.type !== 'wallet' ||
      account.wallet_client_type !== 'privy' ||
      !('id' in account) ||
      !account.id
    ) {
      throw new ForbiddenException(
        'This wallet is not available for server-side signing',
      );
    }
    await this.verifyEmbeddedAddress(account.id, wallet);
    return {
      userId,
      walletId: account.id,
      token:
        typeof authorization === 'object'
          ? authorization.token
          : bearerToken(authorization),
    };
  }

  private async verifyEmbeddedAddress(walletId: string, wallet: string) {
    const owned = await this.client!.wallets()
      .get(walletId)
      .catch(() => {
        throw new ServiceUnavailableException(
          'Unable to verify wallet ownership',
        );
      });
    if (owned.address !== wallet || owned.chain_type !== 'solana')
      throw new ForbiddenException('Wallet ownership could not be verified');
  }

  signingRequest(
    walletId: string,
    transaction: string,
    approvalId: string,
    expiresAt: Date,
    sponsored = false,
  ) {
    if (!this.appId)
      throw new ServiceUnavailableException('Authentication is not configured');
    return {
      version: 1 as const,
      method: 'POST' as const,
      url: `https://api.privy.io/v1/wallets/${encodeURIComponent(walletId)}/rpc`,
      body: sponsored
        ? sponsoredRequestBody(transaction, approvalId)
        : {
            method: 'signTransaction',
            chain_type: 'solana',
            params: { transaction, encoding: 'base64' },
          },
      headers: {
        'privy-app-id': this.appId,
        'privy-idempotency-key': approvalId,
        'privy-request-expiry': String(expiresAt.getTime()),
      },
    };
  }

  /** This call can broadcast. Callers must durably claim the attempt before invoking it. */
  async sendSponsoredTransaction(
    walletId: string,
    signatures: string[],
    transaction: string,
    referenceId: string,
    expiresAt: Date,
  ) {
    assertFinancialExecutionEnabled();
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    const result = await this.client
      .wallets()
      .solana()
      .signAndSendTransaction(walletId, {
        transaction,
        caip2: SPONSORED_SOLANA_CHAIN,
        sponsor: true,
        reference_id: referenceId,
        authorization_context: { signatures },
        idempotency_key: referenceId,
        request_expiry: expiresAt.getTime(),
      });
    if (result.caip2 !== SPONSORED_SOLANA_CHAIN)
      throw new Error('Unexpected sponsored chain');
    return {
      signature: assertSignatureFormat(result.hash),
      signedTransaction: result.signed_transaction,
    };
  }

  /** Read-only recovery. An empty response never proves that a timed-out send failed. */
  async findSponsoredTransaction(walletId: string, referenceId: string) {
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    const response = await fetch(
      `https://api.privy.io/v1/transactions?${new URLSearchParams({ reference_id: referenceId })}`,
      {
        headers: {
          'privy-app-id': this.appId!,
          Authorization: `Basic ${Buffer.from(`${this.appId}:${this.appSecret}`).toString('base64')}`,
        },
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok)
      throw new Error('Sponsored transaction lookup unavailable');
    const result = (await response.json()) as {
      transactions: Array<{
        wallet_id: string;
        reference_id?: string | null;
        caip2: string;
        sponsored?: boolean;
        transaction_hash: string | null;
      }>;
    };
    if (!Array.isArray(result.transactions) || result.transactions.length > 1)
      throw new Error('Ambiguous sponsored transaction recovery');
    const match = result.transactions[0];
    if (!match) return undefined;
    if (
      match.wallet_id !== walletId ||
      match.reference_id !== referenceId ||
      match.caip2 !== SPONSORED_SOLANA_CHAIN ||
      match.sponsored !== true
    )
      throw new Error('Sponsored transaction recovery identity mismatch');
    return match.transaction_hash
      ? assertSignatureFormat(match.transaction_hash)
      : undefined;
  }

  async signTransaction(
    walletId: string,
    authorizationSignature: string,
    transaction: string,
    approvalId: string,
    expiresAt: Date,
  ) {
    assertFinancialExecutionEnabled();
    if (!this.client)
      throw new ServiceUnavailableException('Authentication is not configured');
    try {
      const result = await this.client
        .wallets()
        .solana()
        .signTransaction(walletId, {
          transaction,
          authorization_context: { signatures: [authorizationSignature] },
          idempotency_key: approvalId,
          request_expiry: expiresAt.getTime(),
        });
      return result.signed_transaction;
    } catch (error) {
      // SDK errors may contain request data; never propagate user JWTs or credentials.
      const failure = error as {
        name?: unknown;
        status?: unknown;
        headers?: { get?: (name: string) => string | null };
        error?: { code?: unknown };
      };
      const status =
        typeof failure?.status === 'number' ? failure.status : 'unknown';
      const safe = (value: unknown) =>
        typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,100}$/.test(value)
          ? value
          : 'unknown';
      const code = safe(failure?.error?.code);
      const requestId = safe(failure?.headers?.get?.('x-request-id'));
      this.logger.warn(
        `Privy sign-only request failed: approval=${safe(approvalId)} status=${status} code=${code} requestId=${requestId} type=${safe(failure?.name)}`,
      );
      throw new ServiceUnavailableException({
        message:
          'Privy could not authorize this trade. No transaction was submitted. Sign in again and review a fresh quote.',
        code: 'PRIVY_SIGNING_FAILED',
        submissionState: 'not_submitted',
      });
    }
  }
}
