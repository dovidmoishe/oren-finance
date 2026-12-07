import { awardView, type AwardRow } from './award-view';

const now = new Date('2026-12-07T12:00:00Z');
const row: AwardRow = {
  id: 'a',
  ticker: 'TEST',
  deadline: new Date('2026-12-08T00:00:00Z'),
  status: 'unclaimed',
  weekPaused: false,
  signature: 'sig',
  rawAmount: '7500',
  decimals: 3,
};

describe('award view', () => {
  it.each([
    [{}, 'available'],
    [{ deadline: now }, 'expired'],
    [{ status: 'signed' }, 'pending'],
    [{ status: 'unconfirmed', weekPaused: true }, 'paused'],
    [{ status: 'failed' }, 'pending'],
    [{ status: 'paid' }, 'paid'],
  ] as const)('%j shows as %s', (overrides, status) => {
    expect(awardView({ ...row, ...overrides }, now).status).toBe(status);
  });

  it('shows the exact amount and receipt only once paid', () => {
    expect(awardView({ ...row, status: 'signed' }, now)).toMatchObject({
      amount: null,
      signature: null,
    });
    expect(awardView({ ...row, status: 'paid' }, now)).toMatchObject({
      amount: '7.5',
      signature: 'sig',
    });
  });
});
