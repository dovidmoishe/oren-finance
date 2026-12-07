import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { AppEnv } from '../config/env.schema';
import type { ApprovalRepository } from '../execution/approval.repository';
import type { ApprovalRpc } from '../execution/approval-rpc.service';
import type { PrivateAccountRepository } from './private-account.repository';
import { PrivateAddService, privateAddAmount } from './private-add.service';
import type { RingsDepositBuilder } from './rings-deposit.builder';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
// The builder loads ESM-only packages; its output is checked on mainnet instead.
jest.mock('./rings-deposit.builder', () => ({
  RingsDepositBuilder: jest.fn(),
  assertPrivateAddShape: jest.fn(),
}));
const sponsorshipEligible = jest.fn().mockReturnValue(true);
jest.mock('../execution/gas-sponsorship', () => ({
  sponsorshipEligible: (...args: unknown[]) =>
    sponsorshipEligible(...args) as boolean,
}));
jest.mock('../config/deployment', () => ({
  assertFinancialExecutionEnabled: jest.fn(),
}));

const WALLET = 'CbHi4TLWvfCj514XkB8TUuBDUHV2CDNSZ95RHqrMmUKx';
const PRIVATE = 'Ah8nB75wqJDUBrm2UC6p22qo9qba3HTm7VYLnXXgHdnb';
const REQUEST = '0b8f9c1e-6a7d-4f3b-9e2a-1c5d7e9f0a12';
const PAYER = '8kvtHN7Ygt53MQPSvhcKMWBVtkrV57qsxMV68oSdRWkd';

type Row = Parameters<ApprovalRepository['create']>[0];

function setup(
  options: {
    env?: Partial<AppEnv>;
    signingMode?: 'embedded' | 'external';
    linked?: boolean;
    existing?: Partial<Row>;
    pending?: number;
  } = {},
) {
  const auth = {
    requireApprovalWallet: jest.fn().mockResolvedValue({
      userId: 'user-1',
      walletId: 'wallet-id',
      signingMode: options.signingMode ?? 'embedded',
    }),
  };
  const accounts = {
    find: jest.fn().mockResolvedValue(
      options.linked === false
        ? undefined
        : {
            userId: 'user-1',
            wallet: WALLET,
            accountIndex: 0,
            privateAddress: PRIVATE,
          },
    ),
  };
  const approvals = {
    findReference: jest.fn().mockResolvedValue(
      options.existing
        ? {
            id: 'existing',
            kind: 'private_add',
            referenceId: REQUEST,
            wallet: WALLET,
            executionId: 'execution',
            status: 'prepared',
            feeLamports: '9000',
            expiresAt: new Date(Date.now() + 60_000),
            ...options.existing,
          }
        : undefined,
    ),
    pending: jest.fn().mockResolvedValue(Array(options.pending ?? 0).fill({})),
    create: jest.fn((row: Row) =>
      Promise.resolve({ ...row, id: 'created', status: 'prepared' }),
    ),
  };
  const inspection = {
    inspect: jest.fn().mockResolvedValue('9000'),
    expiryHeight: jest.fn().mockResolvedValue(123),
  };
  const deposits = { build: jest.fn().mockResolvedValue('dHg=') };
  const service = new PrivateAddService(
    auth as unknown as PrivyWalletAuth,
    accounts as unknown as PrivateAccountRepository,
    approvals as unknown as ApprovalRepository,
    inspection as unknown as ApprovalRpc,
    deposits as unknown as RingsDepositBuilder,
    {
      PRIVATE_BALANCE_ENABLED: true,
      PRIVATE_BALANCE_MAX_ADD_USDC: 1000,
      SOLANA_NETWORK: 'mainnet',
      PRIVY_REVIEWED_GAS_SPONSORSHIP: true,
      PRIVY_GAS_SIMULATION_PAYER: PAYER,
      ...options.env,
    } as AppEnv,
  );
  return { service, auth, accounts, approvals, inspection, deposits };
}

const input = { wallet: WALLET, amount: '25.5', requestId: REQUEST };

beforeEach(() => sponsorshipEligible.mockClear().mockReturnValue(true));

describe('privateAddAmount', () => {
  it('reads USDC decimals into base units', () => {
    expect(privateAddAmount('1', 1000)).toBe(1_000_000n);
    expect(privateAddAmount('0.000001', 1000)).toBe(1n);
    expect(privateAddAmount('1000', 1000)).toBe(1_000_000_000n);
  });

  it.each(['0', '0.0', '-1', '1e3', '1.0000001', ' 1', '1,5', '', '01'])(
    'refuses %j',
    (amount) => {
      expect(() => privateAddAmount(amount, 1000)).toThrow(BadRequestException);
    },
  );

  it('refuses more than the cap', () => {
    expect(() => privateAddAmount('1000.000001', 1000)).toThrow('up to 1000');
  });
});

describe('PrivateAddService', () => {
  it('builds the add for the linked private account and stores a sponsored approval', async () => {
    const { service, deposits, approvals, inspection } = setup();
    const view = await service.prepare('Bearer t', input);

    expect(deposits.build).toHaveBeenCalledWith({
      wallet: WALLET,
      privateAddress: PRIVATE,
      amountAtomic: 25_500_000n,
    });
    expect(inspection.inspect).toHaveBeenCalledWith(
      'dHg=',
      WALLET,
      undefined,
      PAYER,
    );
    const row = approvals.create.mock.calls[0][0];
    expect(row).toMatchObject({
      userId: 'user-1',
      walletId: 'wallet-id',
      wallet: WALLET,
      kind: 'private_add',
      referenceId: REQUEST,
      transaction: 'dHg=',
      feeLamports: '9000',
    });
    expect(row.details).toEqual({
      signingMode: 'embedded',
      asset: 'USDC',
      amount: '25.5',
      amountAtomic: '25500000',
      privateAddress: PRIVATE,
      network: 'mainnet',
      gasSponsorship: true,
      gasSimulationPayer: PAYER,
      blockhashExpiryHeight: 123,
    });
    expect(view).toMatchObject({ id: 'created', kind: 'private_add' });
  });

  it('leaves the fee with the wallet for external wallets and when sponsorship is off', async () => {
    for (const options of [
      { signingMode: 'external' as const },
      { env: { PRIVY_REVIEWED_GAS_SPONSORSHIP: false } },
    ]) {
      const { service, approvals, inspection } = setup(options);
      await service.prepare('Bearer t', input);
      expect(inspection.inspect).toHaveBeenCalledWith(
        'dHg=',
        WALLET,
        undefined,
      );
      expect(approvals.create.mock.calls[0][0].details).not.toHaveProperty(
        'gasSponsorship',
      );
    }
  });

  it('never takes a destination from the caller', async () => {
    const { service, deposits } = setup();
    await service.prepare('Bearer t', {
      ...input,
      privateAddress: 'attacker',
    } as typeof input);
    expect(deposits.build).toHaveBeenCalledWith(
      expect.objectContaining({ privateAddress: PRIVATE }),
    );
  });

  it('refuses before building when no private account is linked', async () => {
    const { service, deposits } = setup({ linked: false });
    await expect(service.prepare('Bearer t', input)).rejects.toThrow(
      'Open your private balance',
    );
    expect(deposits.build).not.toHaveBeenCalled();
  });

  it('answers 404 when the feature is off, before any wallet check', async () => {
    const { service, auth } = setup({
      env: { PRIVATE_BALANCE_ENABLED: false },
    });
    await expect(service.prepare('Bearer t', input)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(auth.requireApprovalWallet).not.toHaveBeenCalled();
  });

  it('returns the same approval for a repeated request and refuses a changed one', async () => {
    const details = { amountAtomic: '25500000', privateAddress: PRIVATE };
    const same = setup({ existing: { details } });
    await expect(
      same.service.prepare('Bearer t', input),
    ).resolves.toMatchObject({
      id: 'existing',
    });
    expect(same.deposits.build).not.toHaveBeenCalled();

    const changed = setup({ existing: { details } });
    await expect(
      changed.service.prepare('Bearer t', { ...input, amount: '26' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(changed.approvals.create).not.toHaveBeenCalled();
  });

  it('refuses while another transaction for the wallet is unresolved', async () => {
    const { service, deposits } = setup({ pending: 1 });
    await expect(service.prepare('Bearer t', input)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(deposits.build).not.toHaveBeenCalled();
  });
});
