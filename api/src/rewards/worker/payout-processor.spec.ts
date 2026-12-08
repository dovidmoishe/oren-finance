import {
  ExpiredPayoutUnconfirmedError,
  PayoutQuoteAboveCapError,
  TreasuryShortfallError,
} from '../payout.errors';
import type { PayoutAward } from './payout-award';
import { PayoutProcessor } from './payout-processor';
import type { LockedPayout } from './rewards-worker.repository';

function harness(overrides: Partial<PayoutAward> = {}) {
  const award: PayoutAward = {
    id: 'award-1',
    userId: 'user',
    wallet: 'wallet',
    mint: 'mint',
    allowedMints: ['mint'],
    status: 'claimed',
    alertedIssue: null,
    signedTx: null,
    signature: null,
    rawAmount: null,
    expiryHeight: null,
    preparedSlot: null,
    ...overrides,
  };
  const payout = {
    award,
    recordSigned: jest.fn(),
    markPaid: jest.fn(),
    markFailed: jest.fn(),
    markUnconfirmed: jest.fn(),
    recordIssue: jest.fn(),
    markAlerted: jest.fn(),
  };
  const repository = {
    withNextPayout: jest.fn((work: (p: LockedPayout) => Promise<void>) =>
      work(payout as unknown as LockedPayout).then(() => true),
    ),
    referencePrice: jest.fn().mockResolvedValue('250'),
  };
  const treasury = { prepare: jest.fn(), reconcile: jest.fn() };
  const alert = jest.fn().mockResolvedValue(undefined);
  return {
    payout,
    repository,
    treasury,
    alert,
    processor: new PayoutProcessor(repository, treasury, alert),
  };
}

describe('PayoutProcessor', () => {
  it('signs a claimed award against the reference price', async () => {
    const h = harness();
    h.treasury.prepare.mockResolvedValue({ signature: 's' });
    await h.processor.processNext();
    expect(h.treasury.prepare).toHaveBeenCalledWith(h.payout.award, '250');
    expect(h.payout.recordSigned).toHaveBeenCalledWith({ signature: 's' });
  });

  it('records each failure class under its own issue and alert key', async () => {
    const h = harness({ alertedIssue: 'funding:mint' });
    h.treasury.prepare.mockRejectedValue(
      new PayoutQuoteAboveCapError('pays 9; the cap is 5'),
    );
    await h.processor.processNext();
    expect(h.payout.recordIssue).toHaveBeenCalledWith(
      'PayoutQuoteAboveCapError: pays 9; the cap is 5',
    );
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.payout.markAlerted).toHaveBeenCalledWith(
      'PayoutQuoteAboveCapError',
    );
  });

  it('does not alert twice for the same cause', async () => {
    const h = harness({ alertedIssue: 'funding:mint' });
    h.treasury.prepare.mockRejectedValue(
      new TreasuryShortfallError('Top up', 'mint'),
    );
    await h.processor.processNext();
    expect(h.payout.recordIssue).toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();
  });

  it('keeps only the class name of a foreign error', async () => {
    const h = harness();
    h.treasury.prepare.mockRejectedValue(
      new TypeError('https://rpc.example/?api-key=secret'),
    );
    await h.processor.processNext();
    expect(h.payout.recordIssue).toHaveBeenCalledWith(
      'Payout pending verification (TypeError)',
    );
    expect(h.payout.markAlerted).toHaveBeenCalledWith('verification:TypeError');
  });

  it('holds an expired attempt as unconfirmed without re-signing', async () => {
    const h = harness({ status: 'signed', signature: 'sig' });
    h.treasury.reconcile.mockRejectedValue(
      new ExpiredPayoutUnconfirmedError('sig'),
    );
    await h.processor.processNext();
    expect(h.payout.markUnconfirmed).toHaveBeenCalled();
    expect(h.treasury.prepare).not.toHaveBeenCalled();
    expect(h.payout.markAlerted).toHaveBeenCalledWith('expired:sig');
  });

  it('settles a late receipt for an unconfirmed attempt', async () => {
    const h = harness({ status: 'unconfirmed', signature: 'sig' });
    h.treasury.reconcile.mockResolvedValue({ state: 'paid', fee: 5, rent: 0 });
    await h.processor.processNext();
    expect(h.payout.markPaid).toHaveBeenCalledWith(5, 0);
  });

  it('keeps the attempt when the alert email fails', async () => {
    const h = harness();
    h.treasury.prepare.mockRejectedValue(
      new TreasuryShortfallError('x', 'SOL'),
    );
    h.alert.mockRejectedValue(new Error('smtp down'));
    await expect(h.processor.processNext()).resolves.toBe(true);
    expect(h.payout.markAlerted).not.toHaveBeenCalled();
  });

  it('alerts a finalized failure once and never reconciles it again', async () => {
    const h = harness({ status: 'failed', signature: 'sig' });
    await h.processor.processNext();
    expect(h.treasury.reconcile).not.toHaveBeenCalled();
    expect(h.payout.markAlerted).toHaveBeenCalledWith('chain-failure');
  });
});
