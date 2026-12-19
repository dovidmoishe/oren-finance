import type { ErrorEvent } from '@sentry/core';
import { scrubEvent, scrubText } from './scrub';

const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const SIGNATURE =
  '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
const TX_BASE64 =
  'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+/==';

const TRACE_ID = 'abcdef1234567891abcdef1234567891';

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
              frames: [
                {
                  function: 'sign',
                  vars: { secretKey: 'raw-key' },
                  pre_context: [`const owner = '${WALLET}';`],
                  context_line: `send('${TX_BASE64}')`,
                },
              ],
            },
          },
        ],
      },
      breadcrumbs: [
        { message: `sent ${TX_BASE64}`, data: { to: WALLET } },
        {
          message:
            'rpc https://solana-mainnet.g.alchemy.com/v2/alchemyKey1234567890abcd and https://mainnet.helius-rpc.com/?api-key=heliusSecret&x=1',
        },
        {
          message:
            'fetch failed: https://api.telegram.org/bot123456789:AAH-telegramSecret_xyz/sendMessage',
        },
      ],
      extra: {
        privateKey: 'raw-key',
        nested: { note: `mail user@example.com` },
      },
      tags: { route: '/api/portfolio/:wallet' },
      contexts: {
        // Hex with no 0 also fits the address pattern.
        trace: { trace_id: TRACE_ID, span_id: 'abcdef1234567891' },
        app: { note: `owner ${WALLET}` },
      },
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
      'alchemyKey1234567890abcd',
      'heliusSecret',
      'telegramSecret',
    ])
      expect(sent).not.toContain(secret);

    expect(scrubbed.user).toEqual({ id: 'user-1' });
    expect(scrubbed.exception?.values?.[0].type).toBe('SwapFailedError');
    expect(scrubbed.tags).toEqual({ route: '/api/portfolio/:wallet' });
    // Sentry drops an event whose trace id was rewritten.
    expect(scrubbed.contexts?.trace?.trace_id).toBe(TRACE_ID);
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
