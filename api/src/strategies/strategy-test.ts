import type {
  Decision,
  StrategyTestResult,
  TestAssetSource,
  TestDay,
  TestPlay,
} from '../../types/strategies';
import { PAPER_MODEL } from '../../types/paper';
import type { SessionClose } from '../coingecko/coingecko.client';
import { isNyseTradingDay } from '../paper/market-data';
import { modeledTerms } from '../paper/backtest';
import { settle } from '../paper/strategy';
import { aboveAverage } from '../paper/swing';
import type { Params } from './contract';
import { strategyTargets } from './engine';
import {
  explainFill,
  explainHold,
  explainLimitStop,
  explainSkip,
  usd as formatUsd,
} from './explain';
import { checkBuy, checkRun, type RunLimits } from './limits';
import type { LoadedStrategy } from './sandbox';

/**
 * The strategy test: a strategy version replayed on paper money over a
 * window of completed NYSE sessions, two weeks to a year or custom dates. Each session the strategy decides in the
 * sandbox at the close (through the engine's `strategyTargets`, the same
 * adapter backtests use), and the book moves toward its targets at that
 * close with the backtest's cost model: half the measured round trip on each
 * side, the 1 bp allowance and the fixed fee per fill. Buys pass the run's
 * limits exactly as a paper run's do. Every play, and every quiet day, is
 * explained from the recorded checks.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Sessions in the default test window: about two weeks. */
export const TEST_SESSIONS = 10;
/** Preset windows, in trading sessions back from the last completed close. */
export const TEST_PERIODS = {
  '2w': 10,
  '1m': 21,
  '3m': 63,
  '6m': 126,
  '1y': 252,
} as const;
export type TestPeriod = keyof typeof TEST_PERIODS;
export const isTestPeriod = (v: unknown): v is TestPeriod =>
  typeof v === 'string' && Object.hasOwn(TEST_PERIODS, v);
/** Bounds of a custom window, in trading sessions. */
export const MIN_TEST_SESSIONS = 5;
export const MAX_TEST_SESSIONS = TEST_PERIODS['1y'];
/** Completed closes handed to each decision, as in the paper runner. */
export const TEST_HISTORY = 300;
/**
 * Round trip charged per asset: the 75 bps measured on real Jupiter round
 * trips in the paper lab, which the gates charge too (`MEASURED_ROUND_TRIP_BPS`).
 */
export const TEST_ROUND_TRIP_BPS = 75;
/** Skip moves smaller than this share of the money, as the runner and backtest do. */
const BAND_PCT = 2;
const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);
const MIN_ORDER_RAW = 1_000_000n;
const micro = (usd: number) => BigInt(Math.round(usd * 1e6));
const toUsd = (raw: bigint | number) => Number(raw) / 1e6;
const cents = (v: number) => Math.round(v * 100) / 100;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const nyHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  hourCycle: 'h23',
});

/** 16:00 in New York on a session (00:00 UTC of the trading day). */
export function sessionCloseAt(session: number): number {
  for (const h of [20, 21]) {
    const at = session + h * HOUR;
    if (Number(nyHour.format(at)) === 16) return at;
  }
  return session + 21 * HOUR;
}

/**
 * The last `count` NYSE sessions whose daily close is published by `now`:
 * CoinGecko's close for session D is its 00:00 UTC point on D+1, so a
 * session counts once that point is an hour old.
 */
export function completedSessions(
  now: number,
  count = TEST_SESSIONS,
): number[] {
  const out: number[] = [];
  let day = Math.floor(now / DAY) * DAY;
  while (out.length < count) {
    if (isNyseTradingDay(day) && day + DAY + HOUR <= now) out.unshift(day);
    day -= DAY;
  }
  return out;
}

/** A window the user picked that cannot be tested; the message is safe to show. */
export class InvalidTestWindowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTestWindowError';
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const parseDay = (v: string, what: string) => {
  const t = DATE.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  if (!Number.isFinite(t))
    throw new InvalidTestWindowError(`The ${what} date must be YYYY-MM-DD`);
  return t;
};

export interface TestWindowChoice {
  period?: TestPeriod | null;
  from?: string | null;
  to?: string | null;
}

/**
 * The sessions a test replays: a preset counted back from the last completed
 * close, or every completed session from `from` to `to`. An end date past
 * the last completed close is moved back to it.
 */
export function testWindow(now: number, choice: TestWindowChoice): number[] {
  if (!choice.from && !choice.to)
    return completedSessions(now, TEST_PERIODS[choice.period ?? '2w']);
  if (!choice.from || !choice.to)
    throw new InvalidTestWindowError('Pick both a start and an end date');
  const from = parseDay(choice.from, 'start');
  const latest = completedSessions(now, 1)[0];
  const to = Math.min(parseDay(choice.to, 'end'), latest);
  if (from > to)
    throw new InvalidTestWindowError(
      `Pick a start date on or before ${iso(to)}`,
    );
  const sessions: number[] = [];
  for (let day = from; day <= to; day += DAY) {
    if (isNyseTradingDay(day)) sessions.push(day);
    if (sessions.length > MAX_TEST_SESSIONS)
      throw new InvalidTestWindowError(
        `Pick at most a year (${MAX_TEST_SESSIONS} trading days)`,
      );
  }
  if (sessions.length < MIN_TEST_SESSIONS)
    throw new InvalidTestWindowError(
      `Pick at least ${MIN_TEST_SESSIONS} trading days`,
    );
  return sessions;
}

/**
 * Sessions of history a strategy's settings ask for: the largest numeric
 * param that counts days or sessions, plus the close it is compared with.
 */
export function warmupSessions(
  schema: LoadedStrategy['schema'],
  params: Params,
): number {
  let need = 0;
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type !== 'integer' && spec.type !== 'number') continue;
    if (!/day|session|lookback|length|window|period/i.test(name + spec.label))
      continue;
    const v = Number(params[name] ?? spec.default);
    if (Number.isFinite(v)) need = Math.max(need, Math.ceil(v) + 1);
  }
  return need;
}

export interface StrategyTestInput {
  strategy: LoadedStrategy;
  params: Params;
  assets: string[];
  /** Daily closes per asset, oldest first, including the warm-up before the window. */
  series: Record<string, SessionClose[]>;
  /** Daily closes of the market index (QQQ). */
  index: SessionClose[];
  /** The window's sessions, oldest first. */
  sessions: number[];
  startingUsd: number;
  limits: RunLimits;
  roundTripBps?: Record<string, number>;
  sources: TestAssetSource[];
  indexSource: TestAssetSource;
  /** Notes from loading the data, such as a labelled fallback source. */
  warnings?: string[];
}

/** Closes up to and including `session`, carrying the last one forward over a gap. */
function closesThrough(series: SessionClose[], session: number) {
  const upTo = series.filter((c) => c.session <= session);
  return {
    closes: upTo.slice(-TEST_HISTORY).map((c) => c.close),
    exact: upTo.at(-1)?.session === session,
  };
}

/** Runs the test. Throws when an asset has no close at all by the first session. */
export function runStrategyTest(input: StrategyTestInput): StrategyTestResult {
  const { strategy, assets, sessions, limits } = input;
  if (!sessions.length) throw new Error('no sessions to test');
  const run = strategyTargets(strategy, input.params, assets);
  const rt = Object.fromEntries(
    assets.map((a) => [a, input.roundTripBps?.[a] ?? TEST_ROUND_TRIP_BPS]),
  );
  const warnings = [...(input.warnings ?? [])];

  const need = warmupSessions(strategy.schema, run.params);
  for (const s of [...input.sources, input.indexSource]) {
    const label =
      s === input.indexSource ? `the market index (${s.asset})` : s.asset;
    const where = s.source === 'coingecko' ? 'CoinGecko' : 'the stock feed';
    if (need > 0 && s.sessionsBefore < need)
      warnings.push(
        `${where} has ${s.sessionsBefore} sessions of ${label} before the test, and these settings read up to ${need}. Early checks may use a shorter history than the strategy expects.`,
      );
  }

  let cash = micro(input.startingUsd);
  const qty: Record<string, bigint> = Object.fromEntries(
    assets.map((a) => [a, 0n]),
  );
  const value = (asset: string, price: number) =>
    qty[asset] > 0n
      ? BigInt(
          settle(
            { cash: '0', position: qty[asset].toString() },
            'hold',
            modeledTerms('sell', qty[asset], price, rt[asset]),
          ).liquidationEquityUsdcRaw!,
        )
      : 0n;

  const gaps = new Set<string>();
  let costRaw = 0;
  let fills = 0;
  let skips = 0;
  let spentBudget = 0;
  let previous: Pick<Decision, 'targets' | 'checks'> | null = null;
  const days: TestDay[] = [];
  let hold: { asset: string; qty: bigint }[] | null = null;
  let holdCash = 0n;
  // Run-level limits, as the paper runner applies them after each mark.
  let peakUsd = input.startingUsd;
  let previousCloseUsd: number | null = null;
  let stop: { session: string; cause: string } | null = null;
  let endWeights: Record<string, number> = {};

  for (const session of sessions) {
    const at = sessionCloseAt(session);
    const closes = new Map<string, number[]>();
    const price: Record<string, number> = {};
    for (const a of assets) {
      const r = closesThrough(input.series[a] ?? [], session);
      if (!r.closes.length)
        throw new Error(`no close for ${a} by ${iso(session)}`);
      if (!r.exact && !gaps.has(`${a}:${session}`)) {
        gaps.add(`${a}:${session}`);
        warnings.push(
          `No close for ${a} on ${iso(session)}; the previous close was used.`,
        );
      }
      closes.set(a, r.closes);
      price[a] = r.closes[r.closes.length - 1];
    }
    const indexCloses = closesThrough(input.index, session).closes;
    const trends = [...closes.values()]
      .map((c) => aboveAverage(c, 20))
      .filter((v): v is boolean => v !== null);

    // Buy-and-hold: equal parts of every asset at the first close.
    if (!hold) {
      const slice =
        (micro(input.startingUsd) - FEE * BigInt(assets.length)) /
        BigInt(assets.length);
      holdCash = micro(input.startingUsd);
      hold = assets.map((a) => {
        const fill = settle(
          { cash: holdCash.toString(), position: '0' },
          'buy',
          modeledTerms('buy', slice, price[a], rt[a]),
          slice,
        );
        holdCash = BigInt(fill.book.cash);
        return { asset: a, qty: BigInt(fill.book.position) };
      });
    }

    const plays: TestPlay[] = [];
    let decision: Decision | null = null;
    if (stop)
      plays.push({
        kind: 'hold',
        asset: null,
        usd: null,
        shares: null,
        price: null,
        costUsd: null,
        reason: stop.cause,
        explanation: `Stopped at a limit on ${stop.session}; it stays in cash until you approve new limits.`,
      });
    else
      try {
        run.targets({
          at,
          closes,
          indexCloses,
          breadthPct: trends.length
            ? (100 * trends.filter(Boolean).length) / trends.length
            : null,
        });
        decision = run.decisions.at(-1)!;
      } catch (e) {
        plays.push({
          kind: 'error',
          asset: null,
          usd: null,
          shares: null,
          price: null,
          costUsd: null,
          reason: e instanceof Error ? e.message : String(e),
          explanation: `The strategy could not decide (${e instanceof Error ? e.message : 'error'}); positions are unchanged.`,
        });
      }

    if (decision) {
      let equityRaw = cash;
      for (const a of assets) equityRaw += value(a, price[a]);
      const equity = Number(equityRaw);
      const band = (equity * BAND_PCT) / 100;

      // Sells first, so their cash funds the buys.
      for (const a of assets) {
        const held = Number(value(a, price[a]));
        const target = equity * (decision.targets[a] ?? 0);
        const excess = held - target;
        if (excess <= 0 || (excess <= band && target > 0)) continue;
        const sell =
          target <= 0
            ? qty[a]
            : (qty[a] * BigInt(Math.floor(excess))) / BigInt(Math.max(1, held));
        if (sell <= 0n) continue;
        const fill = settle(
          { cash: cash.toString(), position: qty[a].toString() },
          'sell',
          modeledTerms('sell', sell, price[a], rt[a]),
          sell,
        );
        const proceeds = BigInt(fill.book.cash) - cash;
        const gross = Number(sell) * price[a];
        const cost = gross - Number(proceeds);
        costRaw += cost;
        cash = BigInt(fill.book.cash);
        qty[a] -= sell;
        fills++;
        plays.push({
          kind: 'sell',
          asset: a,
          usd: cents(toUsd(proceeds)),
          shares: Number(sell) / 1e6,
          price: price[a],
          costUsd: cents(toUsd(cost)),
          reason: null,
          explanation: explainFill(
            {
              side: 'sell',
              asset: a,
              usd: toUsd(proceeds),
              shares: Number(sell) / 1e6,
              cause: 'target',
            },
            decision,
          ),
        });
      }

      for (const a of assets) {
        const weight = decision.targets[a] ?? 0;
        if (weight <= 0) continue;
        const held = Number(value(a, price[a]));
        const gap = equity * weight - held;
        if (gap <= band) continue;
        let budget = gap;
        let cappedBy: string | undefined;
        const positionCap = (equity * limits.maxPositionPct) / 100 - held;
        if (budget > positionCap) {
          budget = positionCap;
          cappedBy = `your ${limits.maxPositionPct}% position limit`;
        }
        if (budget > limits.maxOrderUsd * 1e6) {
          budget = limits.maxOrderUsd * 1e6;
          cappedBy = `your ${formatUsd(limits.maxOrderUsd)} order limit`;
        }
        budget = Math.min(budget, Number(cash - FEE));
        const amount = BigInt(Math.max(0, Math.floor(budget)));
        if (amount < MIN_ORDER_RAW) {
          skips++;
          plays.push({
            kind: 'skip',
            asset: a,
            usd: cents(toUsd(Math.max(0, gap))),
            shares: null,
            price: price[a],
            costUsd: null,
            reason: 'not enough cash left for the buy',
            explanation: explainSkip({
              side: 'buy',
              asset: a,
              usd: toUsd(Math.max(0, gap)),
              reason: 'not enough cash left for the buy',
            }),
          });
          continue;
        }
        const bought = BigInt(
          modeledTerms('buy', amount, price[a], rt[a]).quotedOutput,
        );
        const net =
          (bought * BigInt(10000 - PAPER_MODEL.costAllowanceBps)) / 10000n;
        const back =
          (BigInt(modeledTerms('sell', net, price[a], rt[a]).quotedOutput) *
            BigInt(10000 - PAPER_MODEL.costAllowanceBps)) /
            10000n -
          FEE;
        const roundTripCost = toUsd(amount + FEE - back);
        const verdict = checkBuy(limits, {
          asset: a,
          usd: toUsd(amount),
          weightAfterPct: (100 * (held + Number(back))) / equity,
          roundTripBps: rt[a],
          costUsd: roundTripCost,
          costsLastYearUsd: spentBudget,
          equityUsd: equity / 1e6,
        });
        if (!verdict.ok) {
          skips++;
          plays.push({
            kind: 'skip',
            asset: a,
            usd: cents(toUsd(amount)),
            shares: null,
            price: price[a],
            costUsd: null,
            reason: verdict.reason,
            explanation: explainSkip({
              side: 'buy',
              asset: a,
              usd: toUsd(amount),
              reason: verdict.reason,
            }),
          });
          continue;
        }
        const fill = settle(
          { cash: cash.toString(), position: '0' },
          'buy',
          modeledTerms('buy', amount, price[a], rt[a]),
          amount,
        );
        const spent = Number(cash - BigInt(fill.book.cash));
        const got = BigInt(fill.book.position);
        const cost = spent - Number(got) * price[a];
        costRaw += cost;
        spentBudget += roundTripCost;
        cash = BigInt(fill.book.cash);
        qty[a] += got;
        fills++;
        plays.push({
          kind: 'buy',
          asset: a,
          usd: cents(toUsd(amount)),
          shares: Number(got) / 1e6,
          price: price[a],
          costUsd: cents(toUsd(cost)),
          reason: null,
          explanation: explainFill(
            {
              side: 'buy',
              asset: a,
              usd: toUsd(amount),
              shares: Number(got) / 1e6,
              // Modelled, not quoted: the result states the round trip once.
              roundTripBps: null,
              cause: 'target',
              cappedBy,
            },
            decision,
          ),
        });
      }

      if (!plays.length) {
        let total = cash;
        const worth: Record<string, number> = {};
        for (const a of assets) {
          const v = value(a, price[a]);
          total += v;
          if (v > 0n) worth[a] = Number(v);
        }
        const held = Object.fromEntries(
          Object.entries(worth).map(([a, v]) => [a, v / Number(total)]),
        );
        plays.push({
          kind: 'hold',
          asset: null,
          usd: null,
          shares: null,
          price: null,
          costUsd: null,
          reason: null,
          explanation: explainHold(previous, decision, held, assets, BAND_PCT),
        });
      }
      previous = decision;
    }

    let equity = cash;
    for (const a of assets) equity += value(a, price[a]);
    if (!stop) {
      peakUsd = Math.max(peakUsd, toUsd(equity));
      const hit = checkRun(limits, {
        equityUsd: toUsd(equity),
        peakUsd,
        previousCloseUsd,
      });
      if (hit) {
        const sold: string[] = [];
        const sells: TestPlay[] = [];
        for (const a of assets) {
          if (qty[a] <= 0n) continue;
          const fill = settle(
            { cash: cash.toString(), position: qty[a].toString() },
            'sell',
            modeledTerms('sell', qty[a], price[a], rt[a]),
            qty[a],
          );
          const proceeds = BigInt(fill.book.cash) - cash;
          const cost = Number(qty[a]) * price[a] - Number(proceeds);
          costRaw += cost;
          sells.push({
            kind: 'sell',
            asset: a,
            usd: cents(toUsd(proceeds)),
            shares: Number(qty[a]) / 1e6,
            price: price[a],
            costUsd: cents(toUsd(cost)),
            reason: hit.cause,
            explanation: '',
          });
          cash = BigInt(fill.book.cash);
          qty[a] = 0n;
          fills++;
          sold.push(a);
        }
        const explanation = explainLimitStop(hit.cause, sold);
        for (const p of sells) plays.push({ ...p, explanation });
        if (!sells.length)
          plays.push({
            kind: 'hold',
            asset: null,
            usd: null,
            shares: null,
            price: null,
            costUsd: null,
            reason: hit.cause,
            explanation,
          });
        stop = { session: iso(session), cause: hit.cause };
        equity = cash;
      }
      previousCloseUsd = toUsd(equity);
    }
    // What it actually held at this close, which can differ from the targets
    // when a buy was skipped or capped.
    endWeights = {};
    for (const a of assets) {
      const v = value(a, price[a]);
      if (v > 0n && equity > 0n) endWeights[a] = Number(v) / Number(equity);
    }
    let holdEquity = holdCash;
    for (const h of hold) {
      if (h.qty <= 0n) continue;
      holdEquity += BigInt(
        settle(
          { cash: '0', position: h.qty.toString() },
          'hold',
          modeledTerms('sell', h.qty, price[h.asset], rt[h.asset]),
        ).liquidationEquityUsdcRaw!,
      );
    }
    days.push({
      session: iso(session),
      at: new Date(at).toISOString(),
      closes: { ...price },
      targets: decision?.targets ?? {},
      checks: decision?.checks ?? [],
      plays,
      equityUsd: cents(toUsd(equity)),
      cashUsd: cents(toUsd(cash)),
      buyAndHoldUsd: cents(toUsd(holdEquity)),
    });
  }

  const last = days[days.length - 1];
  return {
    window: {
      from: days[0].session,
      to: last.session,
      sessions: days.length,
    },
    startingUsd: input.startingUsd,
    assets,
    params: run.params,
    limits,
    roundTripBps: rt,
    feeUsd: toUsd(FEE),
    sources: input.sources,
    indexSource: input.indexSource,
    days,
    endUsd: last.equityUsd,
    buyAndHoldEndUsd: last.buyAndHoldUsd,
    costUsd: cents(costRaw / 1e6),
    fills,
    skips,
    stop,
    endWeights,
    warnings,
  };
}
