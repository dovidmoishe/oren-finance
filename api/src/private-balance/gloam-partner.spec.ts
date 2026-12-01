import type { AppEnv } from '../config/env.schema';
import type { ApprovalRow } from '../execution/approval.repository';
import {
  GLOAM_SOLANA_MAINNET_CHAIN_ID,
  GloamPartnerReporter,
} from './gloam-partner';

const KEY = 'gloam_live_abc123';
const env = (key?: string) =>
  ({
    GLOAM_SOLANA_BASE_URL: 'https://www.gloam.trade',
    GLOAM_PARTNER_API_KEY: key,
  }) as AppEnv;
const row = (overrides: Partial<ApprovalRow> = {}) =>
  ({
    id: 'approval-1',
    kind: 'private_add',
    signature: 'sig-1',
    ...overrides,
  }) as ApprovalRow;

describe('GloamPartnerReporter', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({
      status: 200,
      json: () => Promise.resolve({ ok: true }),
    });
    global.fetch = fetchMock;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reports a confirmed add with the partner key', async () => {
    await new GloamPartnerReporter(env(KEY)).reportConfirmed(row());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://www.gloam.trade/api/v1/deposits');
    expect(init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
    expect(JSON.parse(init.body as string)).toEqual({
      chainId: GLOAM_SOLANA_MAINNET_CHAIN_ID,
      txHash: 'sig-1',
    });
  });

  it('reports nothing without a key, for other kinds, or without a signature', async () => {
    await new GloamPartnerReporter(env()).reportConfirmed(row());
    await new GloamPartnerReporter(env(KEY)).reportConfirmed(
      row({ kind: 'swap' }),
    );
    await new GloamPartnerReporter(env(KEY)).reportConfirmed(
      row({ signature: null }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws when Gloam refuses or does not answer', async () => {
    fetchMock.mockResolvedValueOnce({
      status: 400,
      json: () => Promise.resolve({ ok: false, error: { code: 'too_old' } }),
    });
    await expect(
      new GloamPartnerReporter(env(KEY)).reportConfirmed(row()),
    ).resolves.toBeUndefined();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(
      new GloamPartnerReporter(env(KEY)).reportConfirmed(row()),
    ).resolves.toBeUndefined();
  });
});
