jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
import { ForbiddenException } from '@nestjs/common';
import { fakeSession } from '../auth/auth-session.testing';
import { VaultController } from './vault.controller';

describe('VaultController', () => {
  const owner = fakeSession({ wallets: ['wallet'] });
  const stranger = fakeSession({ wallets: ['attacker'] });

  it('delegates prepare-lock to VaultService', async () => {
    const vault = {
      prepareLock: jest.fn().mockResolvedValue({
        wallet: 'wallet',
        transaction: 'base64',
      }),
    };
    const controller = new VaultController(vault as never);

    await expect(
      controller.prepareLock(owner, {
        action: 'lock',
        wallet: 'wallet',
        asset: 'NVDA',
        amount: 1,
        unlockAt: new Date('2027-01-01T00:00:00Z'),
      }),
    ).resolves.toEqual({
      wallet: 'wallet',
      transaction: 'base64',
    });
  });

  it('delegates confirm-unlock to VaultService', async () => {
    const vault = {
      confirmUnlock: jest.fn().mockResolvedValue({
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
        status: 'confirmed',
        portfolioRefreshed: true,
      }),
    };
    const controller = new VaultController(vault as never);

    await expect(
      controller.confirmUnlock(owner, {
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
      }),
    ).resolves.toEqual({
      wallet: 'wallet',
      lockAddress: 'lockbox',
      signature: 'sig',
      status: 'confirmed',
      portfolioRefreshed: true,
    });
  });

  it('refuses every wallet route for callers who do not own the wallet', () => {
    const vault = {
      listVaults: jest.fn(),
      prepareLock: jest.fn(),
      prepareUnlock: jest.fn(),
      confirmLock: jest.fn(),
      confirmUnlock: jest.fn(),
    };
    const controller = new VaultController(vault as never);

    expect(() => controller.list(stranger, 'wallet')).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.prepareLock(stranger, {
        action: 'lock',
        wallet: 'wallet',
        asset: 'NVDA',
        amount: 1,
        unlockAt: new Date(),
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.prepareUnlock(stranger, {
        action: 'unlock',
        wallet: 'wallet',
        lockAddress: 'lockbox',
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.confirmUnlock(stranger, {
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.confirmLock(stranger, {
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
        mint: 'mint',
        amount: 1,
        unlockAt: new Date(),
      }),
    ).toThrow(ForbiddenException);
    for (const method of Object.values(vault))
      expect(method).not.toHaveBeenCalled();
  });
});
