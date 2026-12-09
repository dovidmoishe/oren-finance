import type { AppEnv } from '../../config/env.schema';
import {
  matchesFilter,
  pageKeys,
  pagePath,
  routeOf,
} from './growth-page-paths';
import {
  pageBreakdown,
  parsePageQuery,
  referrerChannel,
  splitDimension,
  type PageBreakdownOptions,
  type PageMetricRow,
} from './growth-pages';
import { GrowthPagesService } from './growth-pages.service';
import type { GrowthRepository } from './growth.repository';

const row = (
  day: string,
  source: 'beacon' | 'caddy',
  grain: string,
  dimension: string,
  sessions: number,
  pageviews = sessions,
  dailyUniques = sessions,
): PageMetricRow => ({
  day,
  source,
  grain,
  dimension,
  sessions,
  pageviews,
  dailyUniques,
});

const own = new Set(['oren.finance']);
const options = (
  extra: Partial<PageBreakdownOptions> = {},
): PageBreakdownOptions => ({
  channel: 'all',
  group: 'path',
  match: null,
  limit: 10,
  ownHosts: own,
  ...extra,
});

describe('referrer channels', () => {
  it('sorts referring sites into search, social, AI, other and direct', () => {
    for (const host of [
      'google.com',
      'google.co.uk',
      'google.com.ng',
      'bing.com',
      'duckduckgo.com',
      'search.yahoo.com',
      'yandex.ru',
      'search.brave.com',
      'com.google.android.googlequicksearchbox',
    ])
      expect([host, referrerChannel(host, own)]).toEqual([host, 'search']);
    for (const host of ['t.co', 'x.com', 'l.facebook.com', 'reddit.com'])
      expect([host, referrerChannel(host, own)]).toEqual([host, 'social']);
    expect(referrerChannel('chatgpt.com', own)).toBe('ai');
    // Gemini lives on a Google host but is not a search results page.
    expect(referrerChannel('gemini.google.com', own)).toBe('ai');
    expect(referrerChannel('github.com', own)).toBe('other');
    // A lookalike is not Google.
    expect(referrerChannel('notgoogle.com', own)).toBe('other');
    expect(referrerChannel('(direct)', own)).toBe('direct');
    expect(referrerChannel('oren.finance', own)).toBe('direct');
    expect(referrerChannel('203.0.113.5', own)).toBe('direct');
  });
});

describe('page paths', () => {
  it('drops queries, fragments and trailing slashes and caps the length', () => {
    expect(pagePath('/agents?utm_source=x#top')).toBe('/agents');
    expect(pagePath('/agents/')).toBe('/agents');
    expect(pagePath('/')).toBe('/');
    expect(pagePath('/' + 'news-'.repeat(60))).toHaveLength(200);
    // A long run of letters reads as an id, so it is hidden.
    expect(pagePath('/' + 'a'.repeat(300))).toBe('/:id');
  });

  it('keeps stock asset ids and hides ids that point at a person', () => {
    expect(pagePath('/app/stocks/AAPLx')).toBe('/app/stocks/AAPLx');
    const mint = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
    expect(pagePath(`/app/stocks/${mint}`)).toBe(`/app/stocks/${mint}`);
    expect(pagePath('/app/trades/review/abc123')).toBe('/app/trades/review/*');
    expect(pagePath('/wrapped/xyz/scene/intro')).toBe('/wrapped/*');
    expect(pagePath('/app/leaderboard/some-trader')).toBe('/app/leaderboard/*');
    expect(pagePath('/app/wallet/' + mint)).toBe('/app/wallet/:id');
    expect(pagePath('/u/someone%40example.com')).toBe('/u/:id');
    expect(pagePath('/x/11111111-1111-4111-8111-111111111111')).toBe('/x/:id');
  });

  it('groups dynamic routes and filters by route or page', () => {
    expect(routeOf('/app/stocks/aapl')).toBe('/app/stocks/*');
    expect(routeOf('/changelog/page/2')).toBe('/changelog/page/*');
    expect(routeOf('/agents')).toBe('/agents');
    expect(matchesFilter('/app/stocks/aapl', '/app/stocks/*')).toBe(true);
    expect(matchesFilter('/app/stocks', '/app/stocks/*')).toBe(false);
    expect(matchesFilter('/agents', '/agents')).toBe(true);
    expect(matchesFilter('/agents/x', '/agents')).toBe(false);
    expect(matchesFilter('/anything', null)).toBe(true);
  });

  it('splits a referrer and path dimension on the first space', () => {
    expect(splitDimension('google.com /app/stocks/aapl')).toEqual({
      referrer: 'google.com',
      path: '/app/stocks/aapl',
    });
  });
});

describe('page query', () => {
  it('defaults to every source, each page and no filter', () => {
    expect(parsePageQuery({})).toEqual({
      channel: 'all',
      group: 'path',
      match: null,
    });
    expect(
      parsePageQuery({
        channel: 'search',
        group: 'route',
        match: '/app/stocks/*',
      }),
    ).toEqual({ channel: 'search', group: 'route', match: '/app/stocks/*' });
  });

  it('refuses unknown values', () => {
    expect(parsePageQuery({ channel: 'email' })).toHaveProperty('error');
    expect(parsePageQuery({ group: 'host' })).toHaveProperty('error');
    expect(parsePageQuery({ match: 'app/stocks' })).toHaveProperty('error');
    expect(parsePageQuery({ match: '/a/*/b' })).toHaveProperty('error');
    expect(parsePageQuery({ match: "/a'; drop" })).toHaveProperty('error');
  });
});

describe('page breakdown', () => {
  const metrics = [
    // Day one has both collectors: only the beacon counts.
    row('2026-11-25', 'beacon', 'site', '', 10),
    row('2026-11-25', 'caddy', 'site', '', 99),
    row('2026-11-25', 'caddy', 'path', '/app/stocks/aapl', 99),
    row('2026-11-25', 'beacon', 'path', '/app/stocks/aapl', 4, 6, 4),
    row('2026-11-25', 'beacon', 'path', '/app/stocks/tsla', 2, 2, 2),
    row('2026-11-25', 'beacon', 'path', '/agents', 5, 7, 5),
    row('2026-11-25', 'beacon', 'referrer', 'google.com', 3),
    row('2026-11-25', 'beacon', 'referrer', 'bing.com', 1),
    row('2026-11-25', 'beacon', 'referrer', 't.co', 2),
    row('2026-11-25', 'beacon', 'referrer', '(direct)', 4),
    row(
      '2026-11-25',
      'beacon',
      'page_referrer',
      'google.com /app/stocks/aapl',
      3,
      4,
      3,
    ),
    row(
      '2026-11-25',
      'beacon',
      'page_referrer',
      'bing.com /app/stocks/tsla',
      1,
      1,
      1,
    ),
    row('2026-11-25', 'beacon', 'page_referrer', 't.co /agents', 2, 3, 2),
    row('2026-11-25', 'beacon', 'page_referrer', '(direct) /agents', 3, 4, 3),
    row(
      '2026-11-25',
      'beacon',
      'page_referrer',
      '(direct) /app/stocks/aapl',
      1,
      2,
      1,
    ),
    row(
      '2026-11-25',
      'beacon',
      'page_referrer',
      '(direct) /app/stocks/tsla',
      1,
      1,
      1,
    ),
    row(
      '2026-11-25',
      'beacon',
      'landing',
      'google.com /app/stocks/aapl',
      3,
      5,
      3,
    ),
    row(
      '2026-11-25',
      'beacon',
      'landing',
      'bing.com /app/stocks/tsla',
      1,
      1,
      1,
    ),
    row('2026-11-25', 'beacon', 'landing', 't.co /agents', 2, 3, 2),
    row('2026-11-25', 'beacon', 'landing', '(direct) /agents', 4, 6, 4),
    // Day two predates the per-referrer rollup: only the path grain exists.
    row('2026-11-24', 'beacon', 'site', '', 3),
    row('2026-11-24', 'beacon', 'path', '/app/stocks/aapl', 3, 3, 3),
  ];

  it('ranks every page by pageviews from the path rollup', () => {
    const result = pageBreakdown(metrics, options());
    expect(result.pages.rows).toEqual([
      { key: '/app/stocks/aapl', pageviews: 9, visits: 7, visitors: 7 },
      { key: '/agents', pageviews: 7, visits: 5, visitors: 5 },
      { key: '/app/stocks/tsla', pageviews: 2, visits: 2, visitors: 2 },
    ]);
    expect(result.landings.rows.map((item) => [item.key, item.visits])).toEqual(
      [
        ['/agents', 6],
        ['/app/stocks/aapl', 3],
        ['/app/stocks/tsla', 1],
      ],
    );
    expect(result.splitFrom).toBe('2026-11-25');
    expect(result.channels).toEqual([
      { channel: 'search', visits: 4 },
      { channel: 'social', visits: 2 },
      { channel: 'ai', visits: 0 },
      { channel: 'other', visits: 0 },
      { channel: 'direct', visits: 4 },
    ]);
  });

  it('shows search visits to stock pages, grouped by route', () => {
    const result = pageBreakdown(
      metrics,
      options({ channel: 'search', group: 'route', match: '/app/stocks/*' }),
    );
    expect(result.pages.rows).toEqual([
      { key: '/app/stocks/*', pageviews: 5, visits: 4, visitors: 4 },
    ]);
    expect(result.landings.rows).toEqual([
      { key: '/app/stocks/*', pageviews: 6, visits: 4, visitors: 4 },
    ]);
    const each = pageBreakdown(metrics, options({ channel: 'search' }));
    expect(each.pages.rows.map((item) => item.key)).toEqual([
      '/app/stocks/aapl',
      '/app/stocks/tsla',
    ]);
  });

  it('folds pages past the limit into the totals', () => {
    const result = pageBreakdown(metrics, options({ limit: 1 }));
    expect(result.pages.rows).toHaveLength(1);
    expect(result.pages.otherPages).toBe(2);
    expect(result.pages.total).toEqual({
      pageviews: 18,
      visits: 14,
      visitors: 14,
    });
  });

  it('says there is no split data when the range predates it', () => {
    const early = metrics.filter((item) => item.day === '2026-11-24');
    const result = pageBreakdown(early, options({ channel: 'search' }));
    expect(result.splitFrom).toBeNull();
    expect(result.pages.rows).toEqual([]);
    expect(pageBreakdown(early, options()).pages.rows).toHaveLength(1);
  });

  describe('one visit that opens two stock pages', () => {
    // Google starts one visit on AAPL and the visitor then opens TSLA. Each
    // page counts the visit once; the route rows count it once in all.
    const day = '2026-12-01';
    const visit = [
      row(day, 'beacon', 'site', '', 1, 2, 1),
      row(day, 'beacon', 'referrer', 'google.com', 1, 2, 1),
      row(day, 'beacon', 'path', '/app/stocks/aapl', 1, 1, 1),
      row(day, 'beacon', 'path', '/app/stocks/tsla', 1, 1, 1),
      row(day, 'beacon', 'route', '/app/stocks/*', 1, 2, 1),
      row(day, 'beacon', 'page_referrer', 'google.com /app/stocks/aapl', 1),
      row(day, 'beacon', 'page_referrer', 'google.com /app/stocks/tsla', 1),
      row(day, 'beacon', 'route_referrer', 'google.com /app/stocks/*', 1, 2),
      row(day, 'beacon', 'landing', 'google.com /app/stocks/aapl', 1, 2, 1),
    ];
    const stocks = { key: '/app/stocks/*', pageviews: 2, visits: 1 };

    it('counts it as one visit when grouped by route', () => {
      for (const match of [null, '/app/stocks/*']) {
        const all = pageBreakdown(visit, options({ group: 'route', match }));
        expect(all.pages.rows).toEqual([{ ...stocks, visitors: 1 }]);
        const search = pageBreakdown(
          visit,
          options({ channel: 'search', group: 'route', match }),
        );
        expect(search.pages.rows).toEqual([{ ...stocks, visitors: 1 }]);
        expect(search.channels[0]).toEqual({ channel: 'search', visits: 1 });
        expect(search.landings.rows).toEqual([
          { ...stocks, visitors: 1, pageviews: 2 },
        ]);
      }
    });

    it('still lists each page once by path, and one page under a route filter', () => {
      expect(
        pageBreakdown(visit, options()).pages.rows.map((item) => [
          item.key,
          item.visits,
        ]),
      ).toEqual([
        ['/app/stocks/aapl', 1],
        ['/app/stocks/tsla', 1],
      ]);
      const one = pageBreakdown(
        visit,
        options({ group: 'route', match: '/app/stocks/aapl' }),
      );
      expect(one.pages.rows).toEqual([
        { key: '/app/stocks/*', pageviews: 1, visits: 1, visitors: 1 },
      ]);
    });

    it('adds up the pages on days rolled up before route rows existed', () => {
      const old = [
        row('2026-11-01', 'beacon', 'site', '', 1, 2, 1),
        row('2026-11-01', 'beacon', 'path', '/app/stocks/aapl', 1),
        row('2026-11-01', 'beacon', 'path', '/app/stocks/tsla', 1),
      ];
      const result = pageBreakdown(
        [...old, ...visit],
        options({ group: 'route' }),
      );
      expect(result.pages.rows).toEqual([
        { key: '/app/stocks/*', pageviews: 4, visits: 3, visitors: 3 },
      ]);
    });
  });
});

describe('page keys', () => {
  it('rolls pages up under the path the report shows and the route that combines them', () => {
    expect(
      pageKeys([
        '/app/stocks/aapl',
        '/changelog/page/2',
        '/wrapped/abc',
        '/x/11111111-1111-4111-8111-111111111111',
        '/agents/',
      ]),
    ).toEqual([
      {
        raw: '/app/stocks/aapl',
        page: '/app/stocks/aapl',
        route: '/app/stocks/*',
      },
      {
        raw: '/changelog/page/2',
        page: '/changelog/page/2',
        route: '/changelog/page/*',
      },
      // Private routes and ids are already merged into one page.
      { raw: '/wrapped/abc', page: '/wrapped/*', route: null },
      {
        raw: '/x/11111111-1111-4111-8111-111111111111',
        page: '/x/:id',
        route: null,
      },
      { raw: '/agents/', page: '/agents', route: null },
    ]);
  });
});

describe('page report service', () => {
  it('reads the rollup for the range and returns only aggregate counts', async () => {
    const dailyMetrics = jest
      .fn()
      .mockResolvedValue([
        row('2026-11-25', 'beacon', 'site', '', 2),
        row('2026-11-25', 'beacon', 'path', '/app/trades/review/abc', 2),
        row('2026-11-25', 'beacon', 'landing', 'google.com /wrapped/abc', 2),
      ]);
    const repository = { dailyMetrics } as unknown as GrowthRepository;
    const env = { CORS_ORIGIN: 'https://oren.finance' } as AppEnv;
    const report = await new GrowthPagesService(repository, env).pages(
      '2026-11-25',
      '2026-11-25',
      'Africa/Lagos',
      { channel: 'all', group: 'path', match: null },
    );
    expect(dailyMetrics).toHaveBeenCalledWith(
      '2026-11-25',
      '2026-11-25',
      'Africa/Lagos',
    );
    expect(report.pages.rows[0].key).toBe('/app/trades/review/*');
    expect(report.landings.rows[0].key).toBe('/wrapped/*');
    expect(report.routes).toContain('/app/stocks/*');
    expect(report.channelOptions).toContain('search');
    expect(JSON.stringify(report)).not.toContain('abc');
  });
});
