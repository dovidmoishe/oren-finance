import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  PrivyWalletAuth,
  type AuthCredentials,
} from '../auth/privy-wallet-auth';
import { APP_ENV } from '../config/constants';
import { assertFinancialExecutionEnabled } from '../config/deployment';
import type { AppEnv } from '../config/env.schema';
import {
  ApprovalRepository,
  type ApprovalRow,
} from '../execution/approval.repository';
import { ApprovalRpc } from '../execution/approval-rpc.service';
import { sponsorshipEligible } from '../execution/gas-sponsorship';
import { PrivateAccountRepository } from './private-account.repository';
import { PRIVATE_ACCOUNT_INDEX } from './private-balance.service';
import {
  RingsDepositBuilder,
  assertPrivateAddShape,
} from './rings-deposit.builder';

/** The approval kind for moving USDC from a wallet into its private balance. */
export const PRIVATE_ADD_KIND = 'private_add';
const USDC_DECIMALS = 6;

export interface PrivateAddInput {
  wallet: string;
  /** USDC, as a decimal string with up to six places. */
  amount: string;
  requestId: string;
}

/** `amount` in USDC base units, refusing anything that is not a plain positive decimal. */
export function privateAddAmount(amount: string, maxUsdc: number): bigint {
  if (
    typeof amount !== 'string' ||
    amount.length > 20 ||
    !/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(amount)
  )
    throw new BadRequestException(
      'Enter an amount with up to 6 decimal places',
    );
  const [whole, fraction = ''] = amount.split('.');
  const raw = BigInt(whole + fraction.padEnd(USDC_DECIMALS, '0'));
  if (raw <= 0n) throw new BadRequestException('Enter an amount above zero');
  if (raw > BigInt(maxUsdc) * 1_000_000n)
    throw new BadRequestException(
      `You can add up to ${maxUsdc} USDC at a time`,
    );
  return raw;
}

function usdc(raw: bigint): string {
  const text = raw.toString().padStart(USDC_DECIMALS + 1, '0');
  const fraction = text.slice(-USDC_DECIMALS).replace(/0+$/, '');
  return text.slice(0, -USDC_DECIMALS) + (fraction ? `.${fraction}` : '');
}

/**
 * Prepares "add money to private balance" as a reviewed approval. The server
 * builds the transaction from the user's linked private account, so the client
 * never supplies bytes or a destination. Authorizing, signing and broadcasting
 * then run through the shared approval endpoints.
 */
@Injectable()
export class PrivateAddService {
  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly accounts: PrivateAccountRepository,
    private readonly approvals: ApprovalRepository,
    private readonly inspection: ApprovalRpc,
    private readonly deposits: RingsDepositBuilder,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async prepare(authorization: AuthCredentials, input: PrivateAddInput) {
    assertFinancialExecutionEnabled();
    if (!this.env.PRIVATE_BALANCE_ENABLED) throw new NotFoundException();
    if (this.env.SOLANA_NETWORK !== 'mainnet')
      throw new ServiceUnavailableException(
        'Private balance is available on Solana mainnet only',
      );
    const owner = await this.auth.requireApprovalWallet(
      authorization,
      input.wallet,
    );
    const account = await this.accounts.find(
      owner.userId,
      input.wallet,
      PRIVATE_ACCOUNT_INDEX,
    );
    if (!account)
      throw new BadRequestException(
        'Open your private balance before adding money.',
      );
    const raw = privateAddAmount(
      input.amount,
      this.env.PRIVATE_BALANCE_MAX_ADD_USDC,
    );

    const existing = await this.approvals.findReference(
      owner.userId,
      input.wallet,
      PRIVATE_ADD_KIND,
      input.requestId,
    );
    if (existing) {
      if (
        existing.details.amountAtomic !== String(raw) ||
        existing.details.privateAddress !== account.privateAddress
      )
        throw new ConflictException(
          'This request already belongs to another add',
        );
      return this.view(existing);
    }
    if ((await this.approvals.pending(owner.userId, input.wallet)).length)
      throw new ConflictException(
        'Check your pending transaction before adding money',
      );

    const transaction = await this.deposits.build({
      wallet: input.wallet,
      privateAddress: account.privateAddress,
      amountAtomic: raw,
    });
    assertPrivateAddShape(transaction, input.wallet);

    // Users often hold no SOL, so the fee is sponsored on the same terms as a
    // reviewed trade. Otherwise the wallet pays it and simulation checks it can.
    const details: Record<string, unknown> = {
      signingMode: owner.signingMode,
      asset: 'USDC',
      amount: usdc(raw),
      amountAtomic: String(raw),
      privateAddress: account.privateAddress,
      network: 'mainnet',
    };
    const useSponsorship =
      owner.signingMode !== 'external' &&
      this.env.PRIVY_REVIEWED_GAS_SPONSORSHIP === true &&
      sponsorshipEligible(transaction, input.wallet);
    if (useSponsorship) {
      if (!this.env.PRIVY_GAS_SIMULATION_PAYER)
        throw new ServiceUnavailableException(
          'Gas sponsorship is not configured',
        );
      details.gasSponsorship = true;
      details.gasSimulationPayer = this.env.PRIVY_GAS_SIMULATION_PAYER;
    }
    const feeLamports = await this.inspection.inspect(
      transaction,
      input.wallet,
      undefined,
      ...(useSponsorship ? [this.env.PRIVY_GAS_SIMULATION_PAYER] : []),
    );
    details.blockhashExpiryHeight = await this.inspection.expiryHeight();

    const row = await this.approvals.create({
      userId: owner.userId,
      walletId: owner.walletId,
      wallet: input.wallet,
      kind: PRIVATE_ADD_KIND,
      referenceId: input.requestId,
      executionId: randomUUID(),
      transaction,
      feeLamports,
      expiresAt: new Date(Date.now() + 60_000),
      details,
    });
    return this.view(row);
  }

  private view(row: ApprovalRow) {
    return {
      id: row.id,
      kind: row.kind,
      referenceId: row.referenceId,
      wallet: row.wallet,
      executionId: row.executionId,
      status: row.status,
      details: row.details,
      signature: row.signature ?? undefined,
      feeLamports: row.feeLamports,
      expiresAt: row.expiresAt.toISOString(),
    };
  }
}
