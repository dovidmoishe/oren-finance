import {
  ForwardRefused,
  assertAllowedRpc,
  assertForwardMethod,
  forwardHeaders,
  forwardQuery,
  forwardTarget,
  relayedSendPayload,
} from './gloam-forward';

const BASE = 'https://www.gloam.trade';
const rpc = (body: unknown) => Buffer.from(JSON.stringify(body));
const status = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof ForwardRefused) return error.status;
    throw error;
  }
  return undefined;
};

describe('forwardTarget', () => {
  it('maps the three routes onto Gloam paths', () => {
    expect(forwardTarget(BASE, 'rpc', '', '')).toBe(`${BASE}/api/solana/rpc`);
    expect(forwardTarget(BASE, 'relay', '', '')).toBe(
      `${BASE}/api/solana/relay`,
    );
    expect(forwardTarget(BASE, 'spr', 'prove/abc_1-2/status', '?a=1')).toBe(
      `${BASE}/api/solana/spr/prove/abc_1-2/status?a=1`,
    );
  });

  it.each([
    '',
    '..',
    '../relay',
    'a//b',
    'a/../b',
    'a%2f..',
    'a b',
    '/a',
    'a/',
  ])('refuses the indexer sub-path %j', (subPath) => {
    expect(status(() => forwardTarget(BASE, 'spr', subPath, ''))).toBe(404);
  });

  it('refuses a sub-path on the fixed routes', () => {
    expect(status(() => forwardTarget(BASE, 'rpc', 'x', ''))).toBe(404);
    expect(status(() => forwardTarget(BASE, 'relay', 'x', ''))).toBe(404);
  });
});

describe('forwardQuery', () => {
  it('keeps the query for the indexer only', () => {
    expect(forwardQuery('spr', '/api/solana/spr/x?a=1&b=2')).toBe('?a=1&b=2');
    expect(forwardQuery('rpc', '/api/solana/rpc')).toBe('');
    expect(status(() => forwardQuery('rpc', '/api/solana/rpc?x=1'))).toBe(400);
    expect(status(() => forwardQuery('relay', '/api/solana/relay?x=1'))).toBe(
      400,
    );
  });
});

describe('assertAllowedRpc', () => {
  it('accepts reads the SDK makes, alone or batched', () => {
    expect(() =>
      assertAllowedRpc(
        rpc({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo' }),
      ),
    ).not.toThrow();
    expect(() =>
      assertAllowedRpc(
        rpc([{ method: 'getLatestBlockhash' }, { method: 'isBlockhashValid' }]),
      ),
    ).not.toThrow();
  });

  it.each(['sendTransaction', 'simulateTransaction', 'getProgramAccounts'])(
    'refuses %s',
    (method) => {
      expect(status(() => assertAllowedRpc(rpc({ method })))).toBe(403);
      expect(
        status(() =>
          assertAllowedRpc(rpc([{ method: 'getAccountInfo' }, { method }])),
        ),
      ).toBe(403);
    },
  );

  it('refuses a body that is not a JSON-RPC call', () => {
    expect(status(() => assertAllowedRpc(undefined))).toBe(400);
    expect(status(() => assertAllowedRpc(Buffer.from('not json')))).toBe(400);
    expect(status(() => assertAllowedRpc(rpc([])))).toBe(400);
    expect(status(() => assertAllowedRpc(rpc({ id: 1 })))).toBe(400);
    expect(status(() => assertAllowedRpc(rpc('getAccountInfo')))).toBe(400);
    expect(
      status(() =>
        assertAllowedRpc(rpc(Array(21).fill({ method: 'getAccountInfo' }))),
      ),
    ).toBe(400);
  });
});

describe('assertForwardMethod', () => {
  it('allows POST everywhere and GET except on the RPC', () => {
    expect(() => assertForwardMethod('rpc', 'POST')).not.toThrow();
    expect(() => assertForwardMethod('relay', 'GET')).not.toThrow();
    expect(() => assertForwardMethod('spr', 'GET')).not.toThrow();
    expect(status(() => assertForwardMethod('rpc', 'GET'))).toBe(405);
    expect(status(() => assertForwardMethod('relay', 'DELETE'))).toBe(405);
  });
});

describe('forwardHeaders', () => {
  it('passes the prover headers and drops credentials', () => {
    expect(
      forwardHeaders({
        authorization: 'Bearer session',
        cookie: 'a=b',
        'content-type': 'application/octet-stream',
        'spr-tee': '1',
        'spr-tee-enc': 'abc',
        'x-sync': 'true',
        'x-forwarded-for': '1.2.3.4',
        accept: ['a', 'b'],
      }),
    ).toEqual({
      'content-type': 'application/octet-stream',
      'spr-tee': '1',
      'spr-tee-enc': 'abc',
      'x-sync': 'true',
    });
  });
});

describe('relayedSendPayload', () => {
  const send = (params: unknown, extra: unknown[] = []) =>
    Buffer.from(
      JSON.stringify([{ method: 'sendTransaction', params }, ...extra]),
    );

  it('returns the transaction of a single base64 send', () => {
    expect(relayedSendPayload(send(['AQID', { encoding: 'base64' }]))).toBe(
      'AQID',
    );
  });

  it('returns nothing for bodies that only read', () => {
    expect(
      relayedSendPayload(rpc({ method: 'getAccountInfo' })),
    ).toBeUndefined();
  });

  it('refuses a send batched with other calls or in another encoding', () => {
    expect(
      status(() =>
        relayedSendPayload(
          send(['AQID', { encoding: 'base64' }], [{ method: 'getSlot' }]),
        ),
      ),
    ).toBe(400);
    expect(status(() => relayedSendPayload(send(['AQID'])))).toBe(400);
    expect(
      status(() => relayedSendPayload(send(['AQID', { encoding: 'base58' }]))),
    ).toBe(400);
    expect(
      status(() => relayedSendPayload(send([42, { encoding: 'base64' }]))),
    ).toBe(400);
  });

  it('keeps refusing sends on the read-only check', () => {
    expect(
      status(() => assertAllowedRpc(send(['AQID', { encoding: 'base64' }]))),
    ).toBe(403);
  });
});
