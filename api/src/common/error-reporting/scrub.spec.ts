import type { ErrorEvent } from '@sentry/core';
import { scrubEvent, scrubText } from './scrub';

const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const SIGNATURE =
  '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
const TX_BASE64 =
  'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+/==';

describe('scrubEvent', () => {
  // Every secret the API handles must be gone before an event leaves the
  // process, while the error stays readable enough to debug.
  it('removes wallets, signatures, transactions, emails and credentials', () => {
    const event: ErrorEvent = {
      type: undefined,
      message: `Swap for ${WALLET} failed`,
      request: {
        method: 'POST',
        url: `https://api.oren.finance/api/portfolio/${WALLET}`,
        headers: { authorization: 'Bearer eyJhbGciOi.eyJzdWIi.c2ln' },
        cookies: { 'privy-token': 'secret' },
        data: { transaction: TX_BASE64 },
        query_string: 'email=user@example.com',
      },
      user: { id: 'user-1', email: 'user@example.com', ip_address: '1.2.3.4' },
      exception: {
        values: [
          {
            type: 'SwapFailedError',
            value: `signature ${SIGNATURE} rejected; db postgres://u:pw@db/oren; Failed query: select 1 params: user@example.com,abc`,
            stacktrace: {
              frames: [{ function: 'sign', vars: { secretKey: 'raw-key' } }],
            },
          },
        ],
      },
      breadcrumbs: [{ message: `sent ${TX_BASE64}`, data: { to: WALLET } }],
      extra: {
        privateKey: 'raw-key',
        nested: { note: `mail user@example.com` },
      },
      tags: { route: '/api/portfolio/:wallet' },
    };

    const scrubbed = scrubEvent(event);
    const sent = JSON.stringify(scrubbed);
    for (const secret of [
      WALLET,
      SIGNATURE,
      TX_BASE64,
      'user@example.com',
      'eyJhbGciOi',
      'privy-token',
      'raw-key',
      'pw@db',
      '1.2.3.4',
    ])
      expect(sent).not.toContain(secret);

    expect(scrubbed.user).toEqual({ id: 'user-1' });
    expect(scrubbed.exception?.values?.[0].type).toBe('SwapFailedError');
    expect(scrubbed.tags).toEqual({ route: '/api/portfolio/:wallet' });
  });

  it('replaces an address with a stable hash so events about it still group', () => {
    const first = scrubText(`wallet ${WALLET}`);
    expect(first).toMatch(/^wallet \[addr:[0-9a-f]{8}\]$/);
    expect(scrubText(`again ${WALLET}`)).toContain(first.slice(7));
    expect(scrubText('Job failed for AAPL after 3 tries')).toBe(
      'Job failed for AAPL after 3 tries',
    );
  });
});
