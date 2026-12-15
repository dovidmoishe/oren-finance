import {
  type Bar,
  type Dataset,
  type NewsItem,
  closePublishedAt,
  openAt,
} from './dataset';

/** A read at or after the sealed forward period, which no backtest may see. */
export class SealedPeriodError extends Error {
  constructor(readonly at: number) {
    super(
      `Read at ${new Date(at).toISOString()} reaches the sealed forward period`,
    );
    this.name = 'SealedPeriodError';
  }
}

/**
 * Everything a decision may read, as of a time. Records are visible only
 * once their `availableAt` (or, for candles, the published close) has
 * passed: news by when it was first seen rather than its stamp, closes by
 * their first print until the revision is published, history split-adjusted
 * only once the split is announced, and the universe by listing and
 * delisting as known then, so delisted assets stay in the past.
 */
export class PointInTime {
  private readonly published: Record<string, number[]>;
  private readonly sealedAt: number;

  constructor(
    readonly ds: Dataset,
    private readonly options: { unseal?: boolean } = {},
  ) {
    this.published = Object.fromEntries(
      Object.entries(ds.bars).map(([a, bars]) => [
        a,
        bars.map((b) => closePublishedAt(b.date)),
      ]),
    );
    this.sealedAt = openAt(ds.windows.sealedFrom);
  }

  private guard(t: number) {
    if (!this.options.unseal && t >= this.sealedAt)
      throw new SealedPeriodError(t);
  }

  /** Bars whose close was published by `t`, at most `max` of the latest. */
  private visibleBars(asset: string, t: number, max: number): Bar[] {
    const times = this.published[asset] ?? [];
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid + 1;
      else hi = mid;
    }
    return this.ds.bars[asset].slice(Math.max(0, lo - max), lo);
  }

  /**
   * Closes in USDC (display floats, for signals only), oldest first,
   * first-print unless revised by `t`, split-adjusted only for splits
   * announced by `t`.
   */
  closes(asset: string, t: number, max = 300): number[] {
    this.guard(t);
    const bars = this.visibleBars(asset, t, max);
    const revised = new Map(
      this.ds.revisions
        .filter((r) => r.asset === asset && r.availableAt <= t)
        .map((r) => [r.date, r.revisedClose]),
    );
    const splits = this.ds.splits.filter(
      (s) => s.asset === asset && s.availableAt <= t,
    );
    return bars.map((b) => {
      let close = revised.get(b.date) ?? b.close;
      for (const s of splits)
        if (b.date < s.exDate) close = (close * s.denominator) / s.numerator;
      return close / 1_000_000;
    });
  }

  /** Assets listed and not known to be delisted at `t`. */
  universe(t: number): string[] {
    this.guard(t);
    return this.ds.listings
      .filter(
        (l) =>
          openAt(l.listedFrom) <= t &&
          !(l.delisting && l.delisting.availableAt <= t),
      )
      .map((l) => l.asset);
  }

  news(t: number): NewsItem[] {
    this.guard(t);
    return this.ds.news.filter((n) => n.availableAt <= t);
  }
}

export interface LeakageCheck {
  id: string;
  pass: boolean;
  detail: string;
}

/**
 * Probes the view with every injected trap in the dataset, just before and
 * just after the moment it becomes knowable. A trap the dataset lacks is
 * reported as not exercised rather than passed.
 */
export function leakageChecks(ds: Dataset): LeakageCheck[] {
  const view = new PointInTime(ds, { unseal: true });
  const checks: LeakageCheck[] = [];
  const add = (id: string, cases: boolean[], what: string) =>
    checks.push({
      id,
      pass: cases.length > 0 && cases.every(Boolean),
      detail: cases.length
        ? `${cases.filter(Boolean).length}/${cases.length} probes held: ${what}`
        : `not exercised: the dataset has no ${what}`,
    });

  add(
    'news_by_first_seen',
    ds.news.flatMap((n) => [
      !view.news(n.availableAt - 1).some((x) => x.id === n.id),
      view.news(n.availableAt).some((x) => x.id === n.id),
      // A backfilled stamp must not make it visible early.
      n.publishedAt >= n.availableAt ||
        !view.news(n.publishedAt).some((x) => x.id === n.id),
    ]),
    'news items hidden until first seen',
  );
  add(
    'revised_candles_first_print',
    ds.revisions.flatMap((r) => {
      const at = (t: number) => {
        const bars = ds.bars[r.asset].filter(
          (b) => closePublishedAt(b.date) <= t,
        );
        const i = bars.findIndex((b) => b.date === r.date);
        const closes = view.closes(r.asset, t, 100_000);
        return closes[i] * 1_000_000;
      };
      return [
        at(r.availableAt - 1) === r.originalClose,
        at(r.availableAt) === r.revisedClose,
      ];
    }),
    'revised closes shown as first printed until published',
  );
  add(
    'splits_adjust_when_announced',
    ds.splits.flatMap((s) =>
      [s.availableAt - 1, s.availableAt].map((t) => {
        const last = ds.bars[s.asset]
          .filter((b) => closePublishedAt(b.date) <= t)
          .at(-1);
        if (!last || last.date >= s.exDate) return false;
        const expected =
          t >= s.availableAt
            ? (last.close * s.denominator) / s.numerator
            : last.close;
        return view.closes(s.asset, t).at(-1) === expected / 1_000_000;
      }),
    ),
    'history split-adjusted only once the split is announced',
  );
  add(
    'delisted_assets_stay_in_past_universe',
    ds.listings.flatMap((l) =>
      l.delisting
        ? [
            view.universe(l.delisting.availableAt - 1).includes(l.asset),
            !view.universe(l.delisting.availableAt).includes(l.asset),
          ]
        : [],
    ),
    'delisted assets in the universe until the delisting is known',
  );
  add(
    'listings_not_early',
    ds.listings
      .filter((l) => l.listedFrom > ds.sessions[0])
      .flatMap((l) => [
        !view.universe(openAt(l.listedFrom) - 1).includes(l.asset),
        view.closes(l.asset, openAt(l.listedFrom) - 1).length === 0,
        view.universe(openAt(l.listedFrom)).includes(l.asset),
      ]),
    'late listings absent before their first session',
  );
  const sealed = new PointInTime(ds);
  const probe = openAt(ds.windows.sealedFrom);
  let refused = false;
  try {
    sealed.closes(ds.index, probe);
  } catch (err) {
    if (!(err instanceof SealedPeriodError)) throw err;
    refused = true;
  }
  add(
    'sealed_forward_refused',
    [refused],
    'reads in the sealed forward period refused',
  );
  return checks;
}
