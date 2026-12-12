import { largeAvatar } from './x-api.client';
import {
  catalogStocks,
  cleanCopy,
  rankPicks,
  type CatalogStock,
} from './x-card.scoring';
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
  it('fills a card with related companies when posts point to fewer than three', () => {
    const picks = rankPicks(
      {
        label: 'Builder',
        tags: [
          { post: 1, ticker: 'NVDA' },
          { post: 2, ticker: 'SBUX' },
        ],
        themes: [{ ticker: 'AAPL', theme: 'phone and laptop talk' }],
        // NVDA is already counted, MSFT isn't listed: both are skipped.
        related: ['NVDA', 'MSFT', 'AAPL', 'TSLA'],
      },
      catalog,
      2,
    );
    expect(picks.map((pick) => [pick.ticker, pick.posts])).toEqual([
      ['NVDA', 1],
      ['SBUX', 1],
      ['AAPL', 0],
    ]);
    expect(picks[2].theme).toBe('phone and laptop talk');
  });

  // An influencer who posts about the crypto scene names no product in any one post;
  // their card used to come out empty (no_match) although the model related them.
  it('makes a card from related companies when no post names one', () => {
    const picks = rankPicks(
      {
        label: 'Builder',
        tags: [],
        themes: [{ ticker: 'TSLA', theme: 'road trip clips' }],
        related: ['TSLA', 'AAPL'],
      },
      catalog,
      2,
    );
    expect(picks.map((pick) => [pick.ticker, pick.posts, pick.theme])).toEqual([
      ['TSLA', 0, 'road trip clips'],
      ['AAPL', 0, undefined],
    ]);
  });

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
  it.each([
    'late-night coding sessions',
    'morning coffee runs',
    'Coffee-fuelled builder',
    'AI chip maximalist',
    'road trips & EV charging',
    'Target runs and pumpkin spice',
    'café hopping in Lisbon',
    'Zürich weekends and São Paulo',
    'rugby and pumpkin carving',
    'true crime investigations',
    'bestselling thrillers',
    'Stockholm coffee',
  ])('keeps everyday description %p', (value) => {
    expect(cleanCopy(value, 48)).toBe(value);
  });

  it('collapses whitespace', () => {
    expect(cleanCopy('  coffee   runs ', 48)).toBe('coffee runs');
  });

  it.each([
    // Trade, return and price talk.
    'Buy NVDA now',
    'Sell everything',
    'Guaranteed 10x gains',
    'NVDA to 1000',
    'diamond hands HODL',
    'holding forever',
    'shorting the market',
    'long position in chips',
    'long-term returns',
    'pump and dump',
    'to the moon',
    'gym gains and protein shakes',
    'printing profits',
    'nvidia price target talk',
    'you should buy this',
    'bullish on chips',
    'stock picks',
    'day trading',
    'reinvesting daily',
    'divest and reinvest',
    'stonks forever',
    'stonk enjoyer',
    'hodler life',
    'reselling sneakers',
    'oversold chips',
    'séll everything',
    // Look-alike letters that dodge the word lists.
    'Ѕеll now',
    'ꜱᴇʟʟ now',
    's\u0336ell now',
    'reınvesting',
    // Claims about Oren or scams.
    'Oren rugged me',
    'total rug pull',
    'this is a scam',
    // Numbers, symbols, mentions, tags and links.
    '100x builder',
    '$NVDA fan',
    'up big %',
    'fan of @elonmusk',
    '#AI builder',
    'check www.example.com',
    'https://example.com',
    'example dot com/x',
    '<b>bold</b>',
    'rocket builder 🚀',
    // Profanity and slurs.
    'shitposting legend',
    'Fucking around',
    // Length and emptiness.
    'a'.repeat(49),
    '',
    '   ',
  ])('rejects %p', (value) => {
    expect(cleanCopy(value, 48)).toBeUndefined();
  });

  it('rejects non-strings', () => {
    expect(cleanCopy(42, 48)).toBeUndefined();
    expect(cleanCopy(null, 48)).toBeUndefined();
  });
});

describe('parseTagging', () => {
  it('keeps only well-formed entries', () => {
    expect(
      parseTagging({
        label: 'Builder',
        tags: [{ post: 1, ticker: 'NVDA' }, { post: '2', ticker: 'X' }, null],
        themes: [{ ticker: 'NVDA', theme: 'GPUs' }, { ticker: 1 }],
        related: ['AAPL', 7],
      }),
    ).toEqual({
      label: 'Builder',
      tags: [{ post: 1, ticker: 'NVDA' }],
      themes: [{ ticker: 'NVDA', theme: 'GPUs' }],
      related: ['AAPL'],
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

describe('catalogStocks', () => {
  it('skips rows the catalog could not name, so a card never prints a mint', () => {
    const mint = 'solana-NETqruv6aqCknkyHpuMCBiBM3kxkhTEMPqhqNNUWFUe';
    const stocks = catalogStocks([
      { id: mint, ticker: mint.toUpperCase(), name: mint, logo: 'x' },
      {
        id: 'stock-ztay65fc',
        ticker: 'STOCK-ZTAY65FC',
        name: 'stock-ztay65fc',
      },
      { id: 'coin', ticker: 'COIN', name: 'Coinbase' },
      { id: 'brk', ticker: 'BRK.B', name: 'Berkshire Hathaway' },
      { id: 'coin-2', ticker: 'COIN', name: 'Coinbase' },
      { id: 'blank', name: 'No ticker' },
    ]);
    expect(stocks.map((stock) => stock.ticker)).toEqual(['COIN', 'BRK.B']);
  });
});
