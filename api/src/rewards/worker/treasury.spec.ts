jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
import type { Connection } from '@solana/web3.js';
import type { TreasurySettings } from '../../config/rewards-worker-env';
import {
  ExpiredPayoutNotProvenError,
  ExpiredPayoutUnconfirmedError,
  PayoutDeliveryMismatchError,
  UnexpectedPayoutReceiptError,
} from '../payout.errors';
import type { PayoutAward } from './payout-award';
import { Treasury } from './treasury';

const TREASURY = '11111111111111111111111111111112';

describe('Treasury reconciliation', () => {
  const award: PayoutAward = {
    id: 'award-1',
    userId: 'user',
    wallet: 'recipient',
    mint: 'stock',
    allowedMints: ['stock'],
    status: 'signed',
    alertedIssue: null,
    signature: 'original',
    rawAmount: '25',
    expiryHeight: 100,
    preparedSlot: 50,
    signedTx: Buffer.from('original bytes').toString('base64'),
  };
  const rpc = {
    getParsedTransaction: jest.fn(),
    getEpochInfo: jest.fn(),
    sendRawTransaction: jest.fn(),
    getSignatureStatuses: jest.fn(),
    getFirstAvailableBlock: jest.fn(),
    getSignaturesForAddress: jest.fn(),
  };
  const treasury = new Treasury(
    { walletAddress: TREASURY } as TreasurySettings, // reconcile reads only the address
    rpc as unknown as Connection, // only the methods above are called
    {} as never,
    { getNotificationIdentity: jest.fn() },
    { getQuote: jest.fn() },
  );

  beforeEach(() => {
    jest.resetAllMocks();
    rpc.getEpochInfo.mockResolvedValue({ blockHeight: 101, absoluteSlot: 450 });
    rpc.getParsedTransaction.mockResolvedValue(null);
    rpc.getSignatureStatuses.mockResolvedValue({ value: [null] });
    rpc.getFirstAvailableBlock.mockResolvedValue(10);
    rpc.getSignaturesForAddress.mockResolvedValue([
      { signature: 'older', slot: 40 },
    ]);
  });

  it('rebroadcasts the identical bytes while the blockhash is valid', async () => {
    rpc.getEpochInfo.mockResolvedValue({ blockHeight: 100, absoluteSlot: 440 });
    expect(await treasury.reconcile(award)).toBe('pending');
    expect(rpc.sendRawTransaction).toHaveBeenCalledWith(
      Buffer.from('original bytes'),
      { maxRetries: 0 },
    );
  });

  it('holds an expired signature when the finalized receipt is missing', async () => {
    await expect(treasury.reconcile(award)).rejects.toBeInstanceOf(
      ExpiredPayoutUnconfirmedError,
    );
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('requires a failed receipt to belong to this attempt', async () => {
    rpc.getParsedTransaction.mockResolvedValueOnce({
      transaction: { signatures: ['different'] },
      meta: { err: 'failed' },
    });
    await expect(treasury.reconcile(award)).rejects.toBeInstanceOf(
      UnexpectedPayoutReceiptError,
    );
    rpc.getParsedTransaction.mockResolvedValue({
      transaction: { signatures: ['original'] },
      meta: { err: { InstructionError: [0, 'Custom'] }, fee: 5000 },
    });
    expect(await treasury.reconcile(award)).toEqual({
      state: 'failed',
      fee: 5000,
    });
  });

  it('requires the exact finalized token delta before issuing a receipt', async () => {
    const balance = (qty: string) => ({
      owner: 'recipient',
      mint: 'stock',
      uiTokenAmount: { amount: qty },
    });
    const meta = {
      err: null,
      fee: 5000,
      preBalances: [12_000],
      postBalances: [7000],
      preTokenBalances: [balance('100')],
      postTokenBalances: [balance('124')],
    };
    rpc.getParsedTransaction.mockResolvedValue({
      meta,
      transaction: { signatures: ['original'] },
    });
    await expect(treasury.reconcile(award)).rejects.toBeInstanceOf(
      PayoutDeliveryMismatchError,
    );
    meta.postTokenBalances = [balance('125')];
    expect(await treasury.reconcile(award)).toEqual({
      state: 'paid',
      fee: 5000,
      rent: 0,
    });
  });

  describe('proving an expired attempt absent', () => {
    const unconfirmed = { ...award, status: 'unconfirmed' as const };

    it('passes when complete finalized history from before the attempt omits it', async () => {
      await expect(
        treasury.proveExpiredAbsent(unconfirmed),
      ).resolves.toBeUndefined();
    });

    it.each([
      [
        'the blockhash is still valid',
        () =>
          rpc.getEpochInfo.mockResolvedValue({
            blockHeight: 100,
            absoluteSlot: 440,
          }),
      ],
      [
        'a receipt exists',
        () =>
          rpc.getParsedTransaction.mockResolvedValue({
            transaction: { signatures: ['original'] },
            meta: { err: null },
          }),
      ],
      [
        'a node reports the signature',
        () =>
          rpc.getSignatureStatuses.mockResolvedValue({
            value: [{ confirmationStatus: 'processed' }],
          }),
      ],
      [
        'history before the attempt was pruned',
        () => rpc.getFirstAvailableBlock.mockResolvedValue(60),
      ],
      [
        'the history contains the signature',
        () =>
          rpc.getSignaturesForAddress.mockResolvedValue([
            { signature: 'original', slot: 60 },
          ]),
      ],
      [
        'the history is too long to cover',
        () =>
          rpc.getSignaturesForAddress.mockResolvedValue(
            Array.from({ length: 1000 }, (_, i) => ({
              signature: `s${i}`,
              slot: 400,
            })),
          ),
      ],
    ])('refuses when %s', async (_why, arrange) => {
      arrange();
      await expect(
        treasury.proveExpiredAbsent(unconfirmed),
      ).rejects.toBeInstanceOf(ExpiredPayoutNotProvenError);
    });

    it('pages back until the history reaches before the attempt', async () => {
      rpc.getSignaturesForAddress
        .mockResolvedValueOnce(
          Array.from({ length: 1000 }, (_, i) => ({
            signature: `new${i}`,
            slot: 300,
          })),
        )
        .mockResolvedValueOnce([{ signature: 'old', slot: 20 }]);
      await expect(
        treasury.proveExpiredAbsent(unconfirmed),
      ).resolves.toBeUndefined();
      expect(rpc.getSignaturesForAddress).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ before: 'new999' }),
        'finalized',
      );
    });
  });
});
