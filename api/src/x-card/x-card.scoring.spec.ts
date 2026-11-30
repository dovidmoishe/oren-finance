import { largeAvatar } from './x-api.client';
import { cleanCopy, rankPicks, type CatalogStock } from './x-card.scoring';
import { parseTagging } from './x-card.tagger';

const catalog: CatalogStock[] = [
  {
    assetId: 'nvda',
    ticker: 'NVDA',
    name: 'NVIDIA',
    logo: 'https://x/nvda.png',
  },
  { assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks' },
  { assetId: 'tsla', ticker: 'TSLA', name: 'Tesla' },
  { assetId: 'aapl', ticker: 'AAPL', name: 'Apple' },
];

describe('rankPicks', () => {
  it('counts each post once and keeps the top three by count', () => {
    const picks = rankPicks(
      {
        label: 'AI chip maximalist',
        tags: [
          { post: 1, ticker: 'NVDA' },
          { post: 2, ticker: 'NVDA' },
          { post: 2, ticker: 'SBUX' }, // second tag on post 2 is ignored
          { post: 3, ticker: 'SBUX' },
          { post: 4, ticker: 'TSLA' },
          { post: 5, ticker: 'AAPL' },
          { post: 6, ticker: 'SBUX' },
        ],
        themes: [
          { ticker: 'NVDA', theme: 'late-night coding sessions' },
          { ticker: 'SBUX', theme: 'coffee runs' },
        ],
      },
      catalog,
      6,
    );
    expect(picks.map((pick) => [pick.ticker, pick.posts])).toEqual([
      ['NVDA', 2],
      ['SBUX', 2],
      ['TSLA', 1],
    ]);
    expect(picks[0]).toMatchObject({
      assetId: 'nvda',
      name: 'NVIDIA',
      logo: 'https://x/nvda.png',
      theme: 'late-night coding sessions',
    });
    expect(picks[2].theme).toBeUndefined();
  });

  it('breaks ties by the most recent post and treats the bio as oldest', () => {
    const picks = rankPicks(
      {
        label: '',
        tags: [
          { post: 0, ticker: 'AAPL' },
          { post: 3, ticker: 'TSLA' },
          { post: 1, ticker: 'SBUX' },
        ],
        themes: [],
      },
      catalog,
      3,
    );
    expect(picks.map((pick) => pick.ticker)).toEqual(['SBUX', 'TSLA', 'AAPL']);
  });

  it('drops tickers outside the catalog and out-of-range posts', () => {
    const picks = rankPicks(
      {
        label: '',
        tags: [
          { post: 1, ticker: 'GME' },
          { post: 9, ticker: 'NVDA' },
          { post: -1, ticker: 'NVDA' },
          { post: 1.5, ticker: 'NVDA' },
        ],
        themes: [],
      },
      catalog,
      3,
    );
    expect(picks).toEqual([]);
  });
});

describe('cleanCopy', () => {
  it('keeps short descriptive copy, including everyday buying', () => {
    expect(cleanCopy('  coffee   runs ', 48)).toBe('coffee runs');
    expect(cleanCopy('buying gear on Amazon', 48)).toBe(
      'buying gear on Amazon',
    );
    expect(cleanCopy('gym gains and protein shakes', 48)).toBe(
      'gym gains and protein shakes',
    );
  });

  it.each([
    'you should buy this',
    'great long-term returns',
    'bullish on chips',
    'buy the dip on chips',
    'nvidia price target talk',
    'stock picks',
    'check www.example.com',
    '$NVDA fan',
    'a'.repeat(49),
    '',
  ])('rejects %p', (value) => {
    expect(cleanCopy(value, 48)).toBeUndefined();
  });
});

describe('parseTagging', () => {
  it('keeps only well-formed entries', () => {
    expect(
      parseTagging({
        label: 'Builder',
        tags: [{ post: 1, ticker: 'NVDA' }, { post: '2', ticker: 'X' }, null],
        themes: [{ ticker: 'NVDA', theme: 'GPUs' }, { ticker: 1 }],
      }),
    ).toEqual({
      label: 'Builder',
      tags: [{ post: 1, ticker: 'NVDA' }],
      themes: [{ ticker: 'NVDA', theme: 'GPUs' }],
    });
    expect(parseTagging(null)).toBeNull();
    expect(parseTagging({ tags: 'x', themes: [] })).toBeNull();
  });
});

describe('largeAvatar', () => {
  it('asks X for the 400 px picture', () => {
    expect(
      largeAvatar('https://pbs.twimg.com/profile_images/1/abc_normal.jpg'),
    ).toBe('https://pbs.twimg.com/profile_images/1/abc_400x400.jpg');
  });

  it('refuses other hosts and plain http', () => {
    expect(largeAvatar('https://evil.example/abc_normal.jpg')).toBeUndefined();
    expect(
      largeAvatar('http://pbs.twimg.com/profile_images/1/abc_normal.jpg'),
    ).toBeUndefined();
    expect(largeAvatar(undefined)).toBeUndefined();
  });
});
