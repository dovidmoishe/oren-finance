import { WSOL_MINT } from './wrapped.trades';
import { shortMint, SOL_TOKEN, tokenFromAsset } from './wrapped.tokens';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

describe('tokenFromAsset', () => {
  it('prefers the token-info symbol and the linked image', () => {
    expect(
      tokenFromAsset(MINT, {
        id: MINT,
        content: {
          metadata: { name: 'Jupiter', symbol: 'jup' },
          links: { image: 'https://static.jup.ag/jup/icon.png' },
        },
        token_info: { symbol: 'JUP' },
      }),
    ).toEqual({
      assetId: MINT,
      ticker: 'JUP',
      name: 'Jupiter',
      logo: 'https://static.jup.ag/jup/icon.png',
    });
  });

  it('falls back to metadata, then files, and keeps only https logos', () => {
    expect(
      tokenFromAsset(MINT, {
        content: {
          metadata: { symbol: 'WIF' },
          files: [{ uri: 'https://example.com/wif.png' }],
        },
      }),
    ).toEqual({
      assetId: MINT,
      ticker: 'WIF',
      name: 'WIF',
      logo: 'https://example.com/wif.png',
    });
    expect(
      tokenFromAsset(MINT, {
        content: {
          metadata: { name: 'Plain', symbol: 'PLN' },
          links: { image: 'ipfs://bafy/x.png' },
        },
      }),
    ).not.toHaveProperty('logo');
  });

  it('uses a short mint for a blank symbol and drops nameless tokens', () => {
    expect(
      tokenFromAsset(MINT, {
        content: { metadata: { name: 'No Ticker', symbol: '  ' } },
      }),
    ).toMatchObject({ ticker: shortMint(MINT), name: 'No Ticker' });
    expect(tokenFromAsset(MINT, { content: { metadata: {} } })).toBeNull();
    expect(tokenFromAsset(MINT, null)).toBeNull();
  });

  it('cleans control characters and long names', () => {
    const token = tokenFromAsset(MINT, {
      content: {
        metadata: {
          name: `Evil\u0000\nCoin ${'x'.repeat(80)}`,
          symbol: 'EV\tL',
        },
      },
    });
    expect(token?.ticker).toBe('EVL');
    expect(token?.name.startsWith('EvilCoin')).toBe(true);
    expect(token!.name.length).toBeLessThanOrEqual(32);
  });

  it('returns the fixed SOL entry for wrapped SOL', () => {
    expect(tokenFromAsset(WSOL_MINT, null)).toBe(SOL_TOKEN);
  });
});
