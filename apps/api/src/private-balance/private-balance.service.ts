import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  PrivyWalletAuth,
  type AuthCredentials,
} from '../auth/privy-wallet-auth';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  verifyPrivateAccountLink,
  type PrivateAccountLinkProof,
} from './private-account-link';
import { PrivateAccountRepository } from './private-account.repository';

/** v1 opens one private account per wallet: Gloam's default, index 0. */
export const PRIVATE_ACCOUNT_INDEX = 0;

export type PrivateBalanceStatus = {
  enabled: boolean;
  network: 'mainnet';
  /** The Privy app id and user id the link statement must name. */
  appId: string | null;
  userId: string | null;
  privateAddress: string | null;
};

@Injectable()
export class PrivateBalanceService {
  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly accounts: PrivateAccountRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async status(
    authorization: AuthCredentials,
    wallet: string,
  ): Promise<PrivateBalanceStatus> {
    const userId = await this.auth.requireWallet(authorization, wallet);
    if (!this.env.PRIVATE_BALANCE_ENABLED)
      return {
        enabled: false,
        network: 'mainnet',
        appId: null,
        userId: null,
        privateAddress: null,
      };
    const account = await this.accounts.find(
      userId,
      wallet,
      PRIVATE_ACCOUNT_INDEX,
    );
    return {
      enabled: true,
      network: 'mainnet',
      appId: this.env.PRIVY_APP_ID ?? null,
      userId,
      privateAddress: account?.privateAddress ?? null,
    };
  }

  /** Records which private account this user's wallet opened. Set once. */
  async link(
    authorization: AuthCredentials,
    wallet: string,
    proof: PrivateAccountLinkProof,
  ): Promise<{ privateAddress: string }> {
    if (!this.env.PRIVATE_BALANCE_ENABLED) throw new NotFoundException();
    const userId = await this.auth.requireWallet(authorization, wallet);
    const appId = this.env.PRIVY_APP_ID;
    if (!appId)
      throw new ServiceUnavailableException('Authentication is not configured');

    let link: ReturnType<typeof verifyPrivateAccountLink>;
    try {
      link = verifyPrivateAccountLink(proof, { appId, userId, wallet });
    } catch {
      throw new BadRequestException('Private account link was not accepted');
    }
    if (link.accountIndex !== PRIVATE_ACCOUNT_INDEX)
      throw new BadRequestException('Unsupported private account');

    const stored = await this.accounts.linkOnce({
      userId,
      wallet,
      accountIndex: link.accountIndex,
      privateAddress: link.privateAddress,
    });
    if (!stored || stored.privateAddress !== link.privateAddress)
      throw new ConflictException(
        'A different private account is already linked',
      );
    return { privateAddress: stored.privateAddress };
  }
}
