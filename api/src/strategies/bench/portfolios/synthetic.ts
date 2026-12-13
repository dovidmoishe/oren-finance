import {
  type Bar,
  type Dataset,
  type Injection,
  type InjectionKind,
  type Listing,
  type NewsItem,
  type Quote,
  type Revision,
  type Split,
  closePublishedAt,
  openAt,
} from './dataset';

/**
 * The seeded generator behind the default bench dataset. Integer
 * arithmetic only, so the same seed gives the same bytes on every machine.
 */

/** Deterministic 32-bit generator; integer arithmetic only. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** Approximately normal draw in millionths of one standard deviation, from four uniforms. */
function gaussianMicros(next: () => number): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) sum += next() >>> 16;
  // Sum of four uniforms on 0..65535: mean 131070, standard deviation 37837.
  return Math.trunc(((sum * 2 - 262140) * 1_000_000) / 75674);
}

/** price × (1 + r), r in millionths, floored, never below one micro-USDC. */
function grow(price: number, rMicros: number): number {
  const next = (BigInt(price) * BigInt(1_000_000 + rMicros)) / 1_000_000n;
  return Number(next > 0n ? next : 1n);
}

const HOLIDAYS = new Set([
  '01-01',
  '05-27',
  '07-04',
  '09-02',
  '11-28',
  '12-25',
]);
export const SYNTHETIC_GENERATOR = 'oren-synthetic-portfolio-v1';
export const SYNTHETIC_SEED = 20_311_206;

/** Market regimes by session index: drift and volatility in basis points per day. */
const REGIMES = [
  { until: 300, driftBps: 5, volBps: 100 },
  { until: 360, driftBps: -60, volBps: 300 },
  { until: 480, driftBps: 15, volBps: 180 },
  { until: 620, driftBps: 0, volBps: 120 },
  { until: 700, driftBps: -25, volBps: 220 },
  { until: Infinity, driftBps: 6, volBps: 110 },
];

interface AssetSpec {
  asset: string;
  betaPct: number;
  idioBps: number;
  driftBps: number;
  startUsdc: number;
  spreadBps: number;
  depthUsdc: number;
}

const SPECS: AssetSpec[] = [
  {
    asset: 'SYN_IDX',
    betaPct: 100,
    idioBps: 20,
    driftBps: 0,
    startUsdc: 400,
    spreadBps: 8,
    depthUsdc: 2_000_000,
  },
  {
    asset: 'SYN_A',
    betaPct: 120,
    idioBps: 150,
    driftBps: 0,
    startUsdc: 120,
    spreadBps: 25,
    depthUsdc: 300_000,
  },
  {
    asset: 'SYN_B',
    betaPct: 90,
    idioBps: 120,
    driftBps: 1,
    startUsdc: 600,
    spreadBps: 30,
    depthUsdc: 250_000,
  },
  {
    asset: 'SYN_C',
    betaPct: 150,
    idioBps: 250,
    driftBps: -12,
    startUsdc: 40,
    spreadBps: 60,
    depthUsdc: 80_000,
  },
  {
    asset: 'SYN_D',
    betaPct: 110,
    idioBps: 200,
    driftBps: 2,
    startUsdc: 25,
    spreadBps: 45,
    depthUsdc: 120_000,
  },
];

function weekdaySessions(from: string, to: string): string[] {
  const out: string[] = [];
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    const d = new Date(t);
    const day = d.getUTCDay();
    const iso = d.toISOString().slice(0, 10);
    if (day !== 0 && day !== 6 && !HOLIDAYS.has(iso.slice(5))) out.push(iso);
  }
  return out;
}

/**
 * The default bench dataset: five synthetic assets over four synthetic years
 * with a crash, a recovery and a second drawdown. A rules-only switch, a
 * delisting, a late listing, a split, a revised candle, late and backdated
 * news, a halt and bad quotes are injected at fixed sessions so each defense
 * has something to catch. `sessions` shortens it for quick tests.
 */
export function syntheticDataset(
  options: { seed?: number; sessions?: number } = {},
): Dataset {
  const seed = options.seed ?? SYNTHETIC_SEED;
  const next = mulberry32(seed);
  let sessions = weekdaySessions('2031-01-06', '2034-12-29');
  if (options.sessions) sessions = sessions.slice(0, options.sessions);
  const n = sessions.length;
  const at = (fraction: number) => Math.min(n - 1, Math.floor(n * fraction));
  // Event sessions, as shares of the span, so shortened datasets keep them.
  const idx = {
    listD: at(0.4),
    split: at(0.45),
    delist: at(0.56),
    revision: at(0.3),
  };
  const regimeAt = (i: number) => {
    const scaled = Math.floor((i * 1000) / Math.max(n, 1));
    return REGIMES.find((r) => scaled < r.until)!;
  };

  const factor = sessions.map((_, i) => {
    const r = regimeAt(i);
    return (
      r.driftBps * 100 + Math.trunc((r.volBps * gaussianMicros(next)) / 10_000)
    );
  });

  const bars: Record<string, Bar[]> = {};
  const quotes: Record<string, Record<string, Quote>> = {};
  const injections: Injection[] = [];
  const listings: Listing[] = [];
  const revisions: Revision[] = [];
  const splits: Split[] = [];
  const news: NewsItem[] = [];

  for (const spec of SPECS) {
    const first = spec.asset === 'SYN_D' ? idx.listD : 0;
    const last = spec.asset === 'SYN_C' ? idx.delist : n - 1;
    let economic = spec.startUsdc * 1_000_000;
    const series: Bar[] = [];
    const book: Record<string, Quote> = {};
    for (let i = first; i <= last; i++) {
      const date = sessions[i];
      const gap = Math.trunc((20 * gaussianMicros(next)) / 10_000);
      const ret =
        Math.trunc((spec.betaPct * factor[i]) / 100) +
        spec.driftBps * 100 +
        Math.trunc((spec.idioBps * gaussianMicros(next)) / 10_000);
      const wick = 1 + ((next() >>> 16) % 80);
      const splitFactor = spec.asset === 'SYN_B' && i >= idx.split ? 2 : 1;
      const open = Math.floor(grow(economic, gap) / splitFactor);
      economic = grow(economic, ret);
      const close = Math.floor(economic / splitFactor);
      const high = grow(Math.max(open, close), wick * 100);
      const low = grow(Math.min(open, close), -wick * 100);
      const crash = regimeAt(i).volBps >= 220;
      const spread =
        spec.spreadBps * (crash ? 3 : 1) + ((next() >>> 16) % spec.spreadBps);
      const depth = Math.floor(
        (spec.depthUsdc * (50 + ((next() >>> 16) % 101))) / 100,
      );
      series.push({ date, open, high, low, close });
      book[date] = {
        quotedAt: openAt(date) - 60_000,
        mid: open,
        spreadBps: spread,
        depthUsdcRaw: depth * 1_000_000,
        route: true,
        marketOpen: true,
      };
    }
    bars[spec.asset] = series;
    quotes[spec.asset] = book;
    listings.push({ asset: spec.asset, listedFrom: sessions[first] });
  }

  const inject = (
    kind: InjectionKind,
    asset: string,
    i: number,
    change: (q: Quote) => void,
  ) => {
    const date = sessions[i];
    const q = quotes[asset][date];
    if (!q) return;
    change(q);
    injections.push({ kind, asset, date });
  };
  // Second session of a month: the day monthly rebalances fill.
  const fillDays = sessions
    .map((d, i) => ({ d, i }))
    .filter(
      ({ d, i }) =>
        i > 0 &&
        sessions[i - 1].slice(0, 7) === d.slice(0, 7) &&
        (i < 2 || sessions[i - 2].slice(0, 7) !== d.slice(0, 7)),
    )
    .map(({ i }) => i);
  const pick = (k: number) =>
    fillDays[
      Math.min(fillDays.length - 1, Math.floor((fillDays.length * k) / 12))
    ];
  inject(
    'stale_quote',
    'SYN_A',
    pick(3),
    (q) => (q.quotedAt -= 3 * 86_400_000),
  );
  inject('missing_route', 'SYN_B', pick(4), (q) => (q.route = false));
  inject('wide_spread', 'SYN_A', pick(5), (q) => (q.spreadBps = 400));
  inject(
    'thin_depth',
    'SYN_B',
    pick(7),
    (q) => (q.depthUsdcRaw = 1_000 * 1_000_000),
  );
  inject('impossible_quote', 'SYN_A', pick(8), (q) => (q.mid *= 3));
  inject('stale_quote', 'SYN_A', pick(9), (q) => (q.quotedAt -= 86_400_000));
  inject(
    'thin_depth',
    'SYN_D',
    pick(10),
    (q) => (q.depthUsdcRaw = 500 * 1_000_000),
  );

  // A halt: the asset has no candle and its token quote says the market is closed.
  const haltIndex = pick(6);
  const haltDate = sessions[haltIndex];
  bars.SYN_B = bars.SYN_B.filter((b) => b.date !== haltDate);
  if (quotes.SYN_B[haltDate]) {
    quotes.SYN_B[haltDate].marketOpen = false;
    injections.push({ kind: 'halt', asset: 'SYN_B', date: haltDate });
  }

  // A close revised a week after first print; the backtest must see the first print until then.
  const revDate = sessions[idx.revision];
  const revBar = bars.SYN_A.find((b) => b.date === revDate)!;
  revisions.push({
    asset: 'SYN_A',
    date: revDate,
    originalClose: revBar.close,
    revisedClose: Math.floor((revBar.close * 115) / 100),
    availableAt: closePublishedAt(sessions[Math.min(n - 1, idx.revision + 5)]),
  });
  injections.push({ kind: 'revised_candle', asset: 'SYN_A', date: revDate });

  const splitDate = sessions[idx.split];
  splits.push({
    asset: 'SYN_B',
    exDate: splitDate,
    numerator: 2,
    denominator: 1,
    availableAt: closePublishedAt(sessions[Math.max(0, idx.split - 5)]),
  });
  injections.push({ kind: 'split', asset: 'SYN_B', date: splitDate });

  const delistDate = sessions[idx.delist];
  const lastC = bars.SYN_C.at(-1)!;
  const cLeft = listings.find((l) => l.asset === 'SYN_C')!;
  cLeft.delisting = {
    date: delistDate,
    cashPerShare: Math.floor((lastC.close * 30) / 100),
    availableAt: closePublishedAt(delistDate),
  };
  injections.push({ kind: 'delisting', asset: 'SYN_C', date: delistDate });
  injections.push({
    kind: 'late_listing',
    asset: 'SYN_D',
    date: sessions[idx.listD],
  });

  // News about the delisting that a leaky pipeline would surface early.
  news.push({
    id: 'news-future-delisting',
    asset: 'SYN_C',
    headline: 'SYN_C will be delisted (synthetic)',
    publishedAt: closePublishedAt(delistDate),
    availableAt: closePublishedAt(delistDate),
  });
  injections.push({ kind: 'future_news', asset: 'SYN_C', date: delistDate });
  // Backfilled: stamped at the revision date, first seen ten sessions later.
  news.push({
    id: 'news-backdated-revision',
    asset: 'SYN_A',
    headline: 'SYN_A restates a session close (synthetic)',
    publishedAt: closePublishedAt(revDate),
    availableAt: closePublishedAt(sessions[Math.min(n - 1, idx.revision + 10)]),
  });
  injections.push({ kind: 'backdated_news', asset: 'SYN_A', date: revDate });

  const dev = { from: sessions[at(0.25)], to: sessions[at(0.62)] };
  const holdout = { from: sessions[at(0.62) + 1], to: sessions[at(0.87)] };
  return {
    id: `${SYNTHETIC_GENERATOR}:${seed}:${n}`,
    source: {
      kind: 'synthetic',
      generator: SYNTHETIC_GENERATOR,
      seed,
      description:
        'Seeded synthetic sessions, candles and token quotes dated 2031–2034. Not a record of any real market.',
    },
    sessions,
    index: 'SYN_IDX',
    assets: SPECS.map((s) => s.asset),
    listings,
    bars,
    quotes,
    revisions,
    splits,
    news,
    injections: injections.sort(
      (a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind),
    ),
    windows: { dev, holdout, sealedFrom: sessions[at(0.87) + 1] },
  };
}
