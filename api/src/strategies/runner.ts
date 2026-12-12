import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AssetRef,
  Decision,
  PaperRunBook,
  StrategyContext,
} from '../../types/strategies';
import { PAPER_MODEL, type PaperQuoteTerms } from '../../types/paper';
import { rawToUiNumber } from '../common/amount';
import { netOutput } from '../paper/strategy';
import {
  dailySummary,
  explainFill,
  explainLimitStop,
  explainSkip,
  usd,
} from './explain';
import { checkBuy, checkRun, type RunLimits } from './limits';
import type { LoadedStrategy, StrategySandbox } from './sandbox';
import type { RunRow, StrategyEventType } from './run-writes';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';
import { COINGECKO_ETF_COINS } from '../coingecko/coingecko.client';

/**
 * Runs strategy versions on paper with real quotes. Once per trading day, in
 * the regular session, it reads completed daily closes, asks the strategy
 * for target weights, records the decision, and moves the book toward the
 * targets with Jupiter quotes, inside the run's limits. Every hour in the
 * session it marks the book and checks the run limits; breaking one sells
 * everything and stops the run until the user approves new limits.
 *
 * The same code will drive live runs, with signing in place of paper fills.
 */

export const STRATEGY_MARKET = Symbol('STRATEGY_MARKET');

/** Prices and quotes the runner needs; Tokens and Jupiter in the app, fakes in tests. */
export interface StrategyMarket {
  /** Completed daily closes per NYSE session, oldest first, at most `sessions`. Throws when unavailable. */
  closes(
    ref: { assetId: string; mint?: string; coingeckoId?: string },
    asOf: Date,
    sessions: number,
  ): Promise<number[]>;
  /** A quote for `amountRaw` of the input (micro-USDC to buy, token units to sell). */
  quote(
    mint: string,
    side: 'buy' | 'sell',
    amountRaw: bigint,
  ): Promise<PaperQuoteTerms>;
  /** Whether US stocks trade now (regular session). */
  regular(at: Date): boolean;
}

/** The market index every strategy sees as `ctx.indexCloses`: QQQ, priced by CoinGecko (Tokens has no stock feed for ETFs). */
export const INDEX_REF = {
  assetId: 'invesco-qqq',
  coingeckoId: COINGECKO_ETF_COINS.QQQ,
};

const HOUR = 3_600_000;
const YEAR = 365 * 24 * HOUR;
const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);
/** Skip moves smaller than this share of the money, as the backtest does. */
const BAND = 0.02;
const MIN_ORDER_RAW = 1_000_000n;

const nyDay = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);

const USDC_DECIMALS = 6;

/** Class name only: messages can carry provider URLs. */
const errorName = (e: unknown) => (e instanceof Error ? e.name : 'NonError');
const toUsd = (raw: bigint) => rawToUiNumber(raw, USDC_DECIMALS);

/** Shares a raw token amount stands for. */
const shares = (ref: AssetRef | undefined, raw: bigint) =>
  rawToUiNumber(raw, ref?.decimals ?? 8) * (ref?.uiMultiplier ?? 1);

type Event = {
  type: StrategyEventType;
  payload: Record<string, unknown>;
  explanation: string;
};

/** Share of assets whose latest close is at or above the mean of the 20 before it, as in the backtest. */
function breadth(closes: Record<string, number[]>): number | null {
  const reads = Object.values(closes)
    .filter((c) => c.length >= 21)
    .map((c) => {
      const prior = c.slice(-21, -1);
      return c[c.length - 1] >= prior.reduce((s, v) => s + v, 0) / prior.length;
    });
  return reads.length
    ? (100 * reads.filter(Boolean).length) / reads.length
    : null;
}

@Injectable()
export class StrategyRunner {
  private readonly log = new Logger(StrategyRunner.name);
  private readonly loaded = new Map<string, LoadedStrategy>();

  constructor(
    private readonly store: StrategyRunStore,
    private readonly steps: StrategyStepStore,
    private readonly versions: StrategyVersionStore,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
    @Inject(STRATEGY_MARKET) private readonly market: StrategyMarket,
  ) {}

  /** Steps every due paper run once. */
  async tick(now = new Date()) {
    for (const run of await this.steps.claimDue()) {
      try {
        await this.step(run, now);
      } catch (e) {
        this.log.error({
          msg: 'Strategy run step failed',
          runId: run.id,
          error: errorName(e),
        });
        // Retry in 15 minutes, keeping whatever the step already saved. If
        // even that write fails, the claim's lease expires and the next tick
        // picks the run up again.
        await this.steps
          .reschedule(run.id, new Date(+now + 15 * 60_000))
          .catch((retry: unknown) =>
            this.log.error({
              msg: 'Strategy run retry could not be scheduled',
              runId: run.id,
              error: errorName(retry),
            }),
          );
      }
    }
  }

  async step(run: RunRow, now = new Date()) {
    const book: PaperRunBook = structuredClone(run.book!);
    const later = (ms: number) => new Date(+now + ms);
    // Stopped by the user, Oren or a limit: nothing trades until it is lifted.
    if (
      run.holds.some(
        (h) => h.kind === 'user' || h.kind === 'kill' || h.kind === 'limit',
      )
    )
      return this.steps.saveStep(run.id, {
        book,
        nextAt: later(HOUR),
        events: [],
      });
    if (!this.market.regular(now))
      return this.steps.saveStep(run.id, {
        book,
        nextAt: later(30 * 60_000),
        events: [],
      });

    const refs = run.refs as Record<string, AssetRef>;
    let closes: Record<string, number[]>;
    let indexCloses: number[];
    try {
      closes = {};
      for (const asset of run.assets)
        closes[asset] = await this.market.closes(refs[asset], now, 300);
      indexCloses = await this.market.closes(INDEX_REF, now, 300);
    } catch (e) {
      // Class name only in logs: provider messages can carry URLs and keys.
      this.log.warn({
        msg: 'Strategy run prices unavailable',
        runId: run.id,
        error: errorName(e),
      });
      if (!run.holds.some((h) => h.kind === 'feed'))
        await this.store.hold(
          run.id,
          'feed',
          `prices unavailable since ${now.toISOString().slice(11, 16)} UTC`,
        );
      return this.steps.saveStep(run.id, {
        book,
        nextAt: later(15 * 60_000),
        events: [],
      });
    }
    if (run.holds.some((h) => h.kind === 'feed'))
      run = await this.steps.liftSystemHold(run.id, 'feed');

    const events: Event[] = [];
    const today = nyDay(now);
    if (book.markDay && book.markDay !== today) {
      // Saved now, with the book that closes the day, so the day before reads
      // ahead of today's decision and a retried step never writes it twice.
      const summary: Event[] = [
        {
          type: 'summary',
          payload: { day: book.markDay, equityUsd: book.lastMarkUsd },
          explanation: dailySummary({
            day: book.markDay,
            equityUsd: book.lastMarkUsd ?? 0,
            previousUsd: book.previousCloseUsd,
            startingUsd: 0,
            weights: await this.weights(book, refs).catch((e: unknown) => {
              // The summary still goes out, without the holdings breakdown.
              this.log.warn({
                msg: 'Strategy run weights unavailable for the daily summary',
                runId: run.id,
                error: errorName(e),
              });
              return {};
            }),
            fills: book.dayFills ?? 0,
            skips: book.daySkips ?? 0,
          }),
        },
      ];
      book.previousCloseUsd = book.lastMarkUsd;
      book.dayFills = 0;
      book.daySkips = 0;
      book.markDay = today;
      // Keeps the claim's lease; the step's final save sets the next step.
      await this.steps.saveStep(run.id, {
        book,
        nextAt: later(10 * 60_000),
        events: summary,
      });
    }
    book.markDay = today;

    let decision: Decision | null = null;
    let decisionAt: string | null = null;
    const decided = run.lastDecisionAt && nyDay(run.lastDecisionAt) === today;
    if (!decided) {
      const version = await this.versions.getVersion(run.versionId);
      const strategy = this.load(version.source);
      const ctx: StrategyContext = {
        at: +now,
        closes,
        indexCloses,
        breadthPct: breadth(closes),
      };
      try {
        decision = strategy.evaluate(ctx, run.params, run.state ?? null);
        await this.steps.recordDecision(run.id, {
          at: now,
          ctx,
          stateIn: run.state ?? null,
          decision,
          paramsRevision: run.paramsRevision,
        });
        decisionAt = now.toISOString();
      } catch (e) {
        decision = null;
        events.push({
          type: 'skip',
          payload: { error: e instanceof Error ? e.message : String(e) },
          explanation: `The strategy could not decide this step (${e instanceof Error ? e.message : 'error'}); positions are unchanged and it tries again at its next step.`,
        });
      }
    } else if (
      run.lastDecisionAt &&
      book.appliedDecisionAt !== run.lastDecisionAt.toISOString()
    ) {
      // Today's decision is recorded but an earlier step failed before its
      // trades were saved: rebalance to it now.
      const last = await this.steps.lastDecision(run.id);
      if (last) {
        decision = {
          targets: last.targets,
          checks: last.checks,
          state: last.stateOut ?? null,
        };
        decisionAt = last.at.toISOString();
      }
    }

    const limits: RunLimits = run.limits;
    if (decision) {
      await this.rebalance(book, refs, limits, decision, now, events);
      book.appliedDecisionAt = decisionAt;
    }

    const equity = await this.equity(book);
    book.peakUsd = Math.max(book.peakUsd, equity);
    book.lastMarkUsd = equity;
    book.lastMarkAt = now.toISOString();
    const stop = checkRun(limits, {
      equityUsd: equity,
      peakUsd: book.peakUsd,
      previousCloseUsd: book.previousCloseUsd,
    });
    if (stop) {
      const sold = await this.sellAll(book, refs, now, events);
      book.lastMarkUsd = toUsd(BigInt(book.cashUsdcRaw));
      await this.steps.saveStep(run.id, { book, nextAt: later(HOUR), events });
      return this.store.hold(
        run.id,
        'limit',
        stop.cause,
        undefined,
        explainLimitStop(stop.cause, sold),
      );
    }
    return this.steps.saveStep(run.id, { book, nextAt: later(HOUR), events });
  }

  private load(source: string) {
    let s = this.loaded.get(source);
    if (!s) {
      s = this.sandbox.load(source);
      this.loaded.set(source, s);
    }
    return s;
  }

  /** What each position would fetch if sold now, in micro-USDC, after fees. */
  private async values(book: PaperRunBook) {
    const out: Record<string, bigint> = {};
    for (const [asset, p] of Object.entries(book.positions)) {
      const qty = BigInt(p.quantityRaw);
      if (qty <= 0n) continue;
      const q = await this.market.quote(p.mint, 'sell', qty);
      const net = netOutput(q) - FEE;
      out[asset] = net > 0n ? net : 0n;
    }
    return out;
  }

  private async equity(book: PaperRunBook) {
    const values = await this.values(book);
    return toUsd(
      BigInt(book.cashUsdcRaw) +
        Object.values(values).reduce((s, v) => s + v, 0n),
    );
  }

  private async weights(book: PaperRunBook, refs: Record<string, AssetRef>) {
    const values = await this.values(book);
    const total =
      BigInt(book.cashUsdcRaw) +
      Object.values(values).reduce((s, v) => s + v, 0n);
    void refs;
    return Object.fromEntries(
      Object.entries(values).map(([a, v]) => [
        a,
        total > 0n ? Number(v) / Number(total) : 0,
      ]),
    );
  }

  /** Moves the book toward the decision's targets: sells first so their cash funds the buys. */
  private async rebalance(
    book: PaperRunBook,
    refs: Record<string, AssetRef>,
    limits: RunLimits,
    decision: Decision,
    now: Date,
    events: Event[],
  ) {
    const values = await this.values(book);
    let cash = BigInt(book.cashUsdcRaw);
    const equityRaw = cash + Object.values(values).reduce((s, v) => s + v, 0n);
    const equity = Number(equityRaw);
    const band = equity * BAND;

    for (const [asset, held] of Object.entries(values)) {
      const target = equity * (decision.targets[asset] ?? 0);
      const excess = Number(held) - target;
      if (excess <= band && target > 0) continue;
      if (excess <= 0) continue;
      const position = book.positions[asset];
      const qty = BigInt(position.quantityRaw);
      const sell =
        target <= 0
          ? qty
          : (qty * BigInt(Math.floor(excess))) / (held > 0n ? held : 1n);
      if (sell <= 0n) continue;
      const q = await this.market.quote(position.mint, 'sell', sell);
      const proceeds = netOutput(q) - FEE;
      if (proceeds <= 0n) continue;
      cash += proceeds;
      const left = qty - sell;
      if (left > 0n) position.quantityRaw = String(left);
      else delete book.positions[asset];
      book.dayFills = (book.dayFills ?? 0) + 1;
      events.push({
        type: 'fill',
        payload: {
          side: 'sell',
          asset,
          mint: position.mint,
          quantityRaw: String(sell),
          usdcRaw: String(proceeds),
          quote: q,
        },
        explanation: explainFill(
          {
            side: 'sell',
            asset,
            usd: toUsd(proceeds),
            shares: shares(refs[asset], sell),
            cause: 'target',
          },
          decision,
        ),
      });
    }
    book.cashUsdcRaw = String(cash);

    const costsLastYear = book.costs
      .filter((c) => +now - Date.parse(c.at) < YEAR)
      .reduce((s, c) => s + c.usd, 0);
    let spent = costsLastYear;
    for (const asset of Object.keys(decision.targets)) {
      const weight = decision.targets[asset] ?? 0;
      if (weight <= 0 || !refs[asset]) continue;
      const held = Number(values[asset] ?? 0n);
      const stillHeld = book.positions[asset] ? held : 0;
      const gap = equity * weight - stillHeld;
      if (gap <= band) continue;
      let budget = gap;
      let cappedBy: string | undefined;
      const positionCap = (equity * limits.maxPositionPct) / 100 - stillHeld;
      if (budget > positionCap) {
        budget = positionCap;
        cappedBy = `your ${limits.maxPositionPct}% position limit`;
      }
      if (budget > limits.maxOrderUsd * 1e6) {
        budget = limits.maxOrderUsd * 1e6;
        cappedBy = `your ${usd(limits.maxOrderUsd)} order limit`;
      }
      const available = Number(cash - FEE);
      if (budget > available) budget = available;
      const amount = BigInt(Math.floor(budget));
      if (amount < MIN_ORDER_RAW) continue;
      const mint = refs[asset].mint;
      let bought: bigint;
      let back: bigint;
      let roundTripBps: number | null = null;
      let q: PaperQuoteTerms;
      try {
        q = await this.market.quote(mint, 'buy', amount);
        bought = netOutput(q);
        const exit = await this.market.quote(mint, 'sell', bought);
        back = netOutput(exit) - FEE;
        roundTripBps = Math.round(
          (10_000 * Number(amount + FEE - back)) / Number(amount),
        );
      } catch (e) {
        book.daySkips = (book.daySkips ?? 0) + 1;
        events.push({
          type: 'skip',
          payload: {
            side: 'buy',
            asset,
            usdcRaw: String(amount),
            error: e instanceof Error ? e.message : String(e),
          },
          explanation: explainSkip({
            side: 'buy',
            asset,
            usd: toUsd(amount),
            reason: 'no route could be quoted',
          }),
        });
        continue;
      }
      const costUsd = toUsd(amount + FEE - back);
      const verdict = checkBuy(limits, {
        asset,
        usd: toUsd(amount),
        weightAfterPct: (100 * (stillHeld + Number(back))) / equity,
        roundTripBps,
        costUsd,
        costsLastYearUsd: spent,
        equityUsd: equity / 1e6,
      });
      if (!verdict.ok) {
        book.daySkips = (book.daySkips ?? 0) + 1;
        events.push({
          type: 'skip',
          payload: {
            side: 'buy',
            asset,
            usdcRaw: String(amount),
            rule: verdict.rule,
            roundTripBps,
          },
          explanation: explainSkip({
            side: 'buy',
            asset,
            usd: toUsd(amount),
            reason: verdict.reason,
          }),
        });
        continue;
      }
      cash -= amount + FEE;
      const position = book.positions[asset] ?? { mint, quantityRaw: '0' };
      position.quantityRaw = String(BigInt(position.quantityRaw) + bought);
      book.positions[asset] = position;
      book.costs.push({ at: now.toISOString(), usd: costUsd });
      spent += costUsd;
      book.dayFills = (book.dayFills ?? 0) + 1;
      events.push({
        type: 'fill',
        payload: {
          side: 'buy',
          asset,
          mint,
          usdcRaw: String(amount),
          quantityRaw: String(bought),
          roundTripBps,
          costUsd,
          quote: q,
        },
        explanation: explainFill(
          {
            side: 'buy',
            asset,
            usd: toUsd(amount),
            shares: shares(refs[asset], bought),
            roundTripBps,
            cause: 'target',
            cappedBy,
          },
          decision,
        ),
      });
    }
    book.cashUsdcRaw = String(cash);
    book.costs = book.costs.filter((c) => +now - Date.parse(c.at) < YEAR);
  }

  /** Sells every position to stop at a limit. Returns what was sold, for the explanation. */
  private async sellAll(
    book: PaperRunBook,
    refs: Record<string, AssetRef>,
    now: Date,
    events: Event[],
  ) {
    let cash = BigInt(book.cashUsdcRaw);
    const sold: string[] = [];
    for (const [asset, p] of Object.entries(book.positions)) {
      const qty = BigInt(p.quantityRaw);
      const q = await this.market.quote(p.mint, 'sell', qty);
      const proceeds = netOutput(q) - FEE;
      cash += proceeds > 0n ? proceeds : 0n;
      delete book.positions[asset];
      sold.push(`${asset} for ${usd(toUsd(proceeds))}`);
      book.dayFills = (book.dayFills ?? 0) + 1;
      events.push({
        type: 'fill',
        payload: {
          side: 'sell',
          asset,
          mint: p.mint,
          quantityRaw: p.quantityRaw,
          usdcRaw: String(proceeds),
          cause: 'limit',
          at: now.toISOString(),
        },
        explanation: explainFill(
          {
            side: 'sell',
            asset,
            usd: toUsd(proceeds),
            shares: shares(refs[asset], qty),
            cause: 'limit',
          },
          null,
        ),
      });
    }
    book.cashUsdcRaw = String(cash);
    return sold;
  }
}
