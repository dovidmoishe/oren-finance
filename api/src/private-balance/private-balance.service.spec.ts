import { generateKeyPairSync, sign } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import bs58 from 'bs58';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { AppEnv } from '../config/env.schema';
import { privateAccountLinkMessage } from './private-account-link';
import type {
  PrivateAccount,
  PrivateAccountRepository,
} from './private-account.repository';
import { PrivateBalanceService } from './private-balance.service';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const APP = 'app-1';
const USER = 'did:privy:user-1';

function account() {
  const keys = generateKeyPairSync('ed25519');
  const raw = Buffer.from(
    keys.publicKey.export({ format: 'jwk' }).x!,
    'base64url',
  );
  return { address: bs58.encode(raw), privateKey: keys.privateKey };
}
const main = account();
const privateAccount = account();

function proof(accountIndex = 0) {
  const now = Date.now();
  const message = privateAccountLinkMessage({
    version: 1,
    appId: APP,
    userId: USER,
    wallet: main.address,
    privateAddress: privateAccount.address,
    accountIndex,
    issuedAt: now - 1_000,
    validUntil: now + 60_000,
  });
  return {
    message,
    signature: sign(
      null,
      Buffer.from(message),
      privateAccount.privateKey,
    ).toString('base64'),
  };
}

function setup(
  options: {
    enabled?: boolean;
    stored?: PrivateAccount;
    linked?: PrivateAccount | null;
  } = {},
) {
  const auth = { requireWallet: jest.fn().mockResolvedValue(USER) };
  const accounts = {
    find: jest.fn().mockResolvedValue(options.stored),
    linkOnce: jest.fn((input: PrivateAccount) =>
      Promise.resolve(
        options.linked === undefined ? input : (options.linked ?? undefined),
      ),
    ),
  };
  const service = new PrivateBalanceService(
    auth as unknown as PrivyWalletAuth,
    accounts as unknown as PrivateAccountRepository,
    {
      PRIVATE_BALANCE_ENABLED: options.enabled ?? true,
      PRIVY_APP_ID: APP,
    } as AppEnv,
  );
  return { service, auth, accounts };
}

describe('PrivateBalanceService', () => {
  it('reports the linked private address for the caller only after the wallet check', async () => {
    const stored = {
      userId: USER,
      wallet: main.address,
      accountIndex: 0,
      privateAddress: privateAccount.address,
    };
    const { service, auth } = setup({ stored });
    await expect(service.status('Bearer t', main.address)).resolves.toEqual({
      enabled: true,
      network: 'mainnet',
      appId: APP,
      userId: USER,
      privateAddress: privateAccount.address,
    });
    expect(auth.requireWallet).toHaveBeenCalledWith('Bearer t', main.address);
  });

  it('reports disabled without reading accounts', async () => {
    const { service, accounts } = setup({ enabled: false });
    await expect(
      service.status('Bearer t', main.address),
    ).resolves.toMatchObject({
      enabled: false,
      privateAddress: null,
    });
    expect(accounts.find).not.toHaveBeenCalled();
    await expect(
      service.link('Bearer t', main.address, proof()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('links a private account that signed for this user and wallet', async () => {
    const { service, accounts } = setup();
    await expect(
      service.link('Bearer t', main.address, proof()),
    ).resolves.toEqual({
      privateAddress: privateAccount.address,
    });
    expect(accounts.linkOnce).toHaveBeenCalledWith({
      userId: USER,
      wallet: main.address,
      accountIndex: 0,
      privateAddress: privateAccount.address,
    });
  });

  it('refuses a proof for another wallet and stores nothing', async () => {
    const { service, accounts } = setup();
    await expect(
      service.link('Bearer t', account().address, proof()),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(accounts.linkOnce).not.toHaveBeenCalled();
  });

  it('refuses an account index other than the default', async () => {
    const { service, accounts } = setup();
    await expect(
      service.link('Bearer t', main.address, proof(1)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(accounts.linkOnce).not.toHaveBeenCalled();
  });

  it('never replaces an existing link', async () => {
    const other = {
      userId: USER,
      wallet: main.address,
      accountIndex: 0,
      privateAddress: account().address,
    };
    await expect(
      setup({ linked: other }).service.link('Bearer t', main.address, proof()),
    ).rejects.toBeInstanceOf(ConflictException);
    // The private address is already linked by someone else.
    await expect(
      setup({ linked: null }).service.link('Bearer t', main.address, proof()),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
