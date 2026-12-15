import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AssetRef,
  Decision,
  DecisionInputs,
  PaperRunBook,
  StrategyContext,
} from '../../types/strategies';
import type {
  RunJobCheckpoint,
  RunJobOutcome,
} from '../database/strategy-jobs.schema';
import { dailySummary, explainLimitStop } from './explain';
import { checkRun } from './limits';
import {
  bookEquity,
  bookWeights,
  rebalance,
  sellAll,
  toUsd,
  type StepEvent,
} from './paper-trades';
import { priceModeOf } from './price-modes';
import type { RunLease, StepJob } from './run-jobs';
import { breadth, nyDay, readPrices, type Prices } from './run-prices';
import type { RunRow } from './run-writes';
import type { LoadedStrategy, StrategySandbox } from './sandbox';
import {
  QuoteUnavailableError,
  STRATEGY_MARKET,
  type StrategyMarket,
} from './strategy-market';
import { StrategyStepStore } from './strategy-steps.store';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';

/**
 * Runs strategy versions on paper with real quotes. Once per trading day, in
 * the regular session, it reads completed daily closes, asks the strategy
 * for target weights, records the decision, and moves the book toward the
 * targets with Jupiter quotes, inside the run's limits. Every hour in the
 * session it marks the book and checks the run limits; breaking one sells
 * everything and stops the run until the user approves new limits.
 *
 * Prices or quotes that cannot be had right now hold the run under a `feed`
 * hold that lifts itself: it steps again in 15 minutes and carries on once
 * they are back. Any other failure is thrown, for the job's retries.
 *
 * The same code will drive live runs, with signing in place of paper fills.
 */

const HOUR = 3_600_000;
const DATA_RETRY_MS = 15 * 60_000;

/** Class name only: messages can carry provider URLs. */
const errorName = (e: unknown) => (e instanceof Error ? e.name : 'NonError');

/** One step in progress: the run, the book it changes and the job it writes under. */
interface Step {
  run: RunRow;
  now: Date;
  book: PaperRunBook;
  refs: Record<string, AssetRef>;
  job: (
    checkpoint: RunJobCheckpoint,
    done?: RunJobOutcome,
  ) => StepJob | undefined;
}

interface Decided {
  decision: Decision | null;
  decisionAt: string | null;
}
const NOTHING_TO_TRADE: Decided = { decision: null, decisionAt: null };

const later = (s: Step, ms: number) => new Date(+s.now + ms);
const feedHeld = (run: RunRow) => run.holds.some((h) => h.kind === 'feed');
const decidedToday = (run: RunRow, now: Date) =>
  !!run.lastDecisionAt && nyDay(run.lastDecisionAt) === nyDay(now);

@Injectable()
export class StrategyRunner {
  private readonly log = new Logger(StrategyRunner.name);
  private readonly loaded = new Map<string, LoadedStrategy>();

  constructor(
    private readonly steps: StrategyStepStore,
    private readonly versions: StrategyVersionStore,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
    @Inject(STRATEGY_MARKET) private readonly market: StrategyMarket,
  ) {}

  /**
   * Steps one paper run. Under a job (`lease`), every write checks the lease
   * in its own transaction and the last one finishes the job, so a step that
   * is redelivered, or taken over after its worker stalled, saves its fills
   * and costs once. A test may step a run directly, without a lease.
   */
  async step(run: RunRow, now = new Date(), lease?: RunLease) {
    const s: Step = {
      run,
      now,
      book: structuredClone(run.book!),
      refs: run.refs as Record<string, AssetRef>,
      job: (checkpoint, done) => lease && { lease, checkpoint, done },
    };
    const idle = await this.idle(s);
    if (idle) return idle;
    const prices = await readPrices(this.market, s.run, s.refs, s.now);
    if (prices.missing.length)
      return this.waitForData(
        s,
        prices.error === 'StalePricesError' ? 'stale' : 'prices',
        prices.missing,
        prices.error,
      );
    // Deciding needs a running run; otherwise the hold lifts with the last save.
    if (feedHeld(s.run) && !decidedToday(s.run, now))
      s.run = await this.steps.liftSystemHold(s.run.id, 'feed', s.job({}));
    await this.closeDay(s);
    const events: StepEvent[] = [];
    const { decision, decisionAt } = await this.decide(s, prices, events);
    // What to save if a quote fails part-way: nothing of the trades.
    const kept = { book: structuredClone(s.book), events: [...events] };
    try {
      return await this.trade(s, decision, decisionAt, events);
    } catch (e) {
      if (!(e instanceof QuoteUnavailableError)) throw e;
      const asset = Object.entries(s.refs).find(([, r]) => r.mint === e.mint);
      s.book = kept.book;
      return this.waitForData(
        s,
        'quotes',
        [asset?.[0] ?? e.mint],
        e.source,
        kept.events,
      );
    }
  }

  /** Held by the user, Oren or a limit, or the market is shut: nothing to do now. */
  private async idle(s: Step) {
    if (
      s.run.holds.some(
        (h) => h.kind === 'user' || h.kind === 'kill' || h.kind === 'limit',
      )
    )
      return this.steps.saveStep(
        s.run.id,
        { book: s.book, nextAt: later(s, HOUR), events: [] },
        s.job({ phase: 'saved' }, 'held'),
      );
    if (!this.market.regular(s.now))
      return this.steps.saveStep(
        s.run.id,
        { book: s.book, nextAt: later(s, 30 * 60_000), events: [] },
        s.job({ phase: 'saved' }, 'closed'),
      );
    return null;
  }

  /**
   * Prices or quotes are unavailable: hold under `feed`, which lifts itself,
   * and step again in 15 minutes. `events` (a decision's skip) still save.
   */
  private waitForData(
    s: Step,
    what: 'prices' | 'stale' | 'quotes',
    missing: string[],
    error: string,
    events: StepEvent[] = [],
  ) {
    // Class name only in logs: provider messages can carry URLs and keys.
    this.log.warn({
      msg:
        what === 'stale'
          ? 'Strategy run prices out of date'
          : `Strategy run ${what} unavailable`,
      runId: s.run.id,
      missing,
      error,
    });
    const since = `since ${s.now.toISOString().slice(11, 16)} UTC`;
    const cause =
      what === 'stale'
        ? `prices out of date ${since}`
        : `${what} unavailable ${since}`;
    return this.steps.saveStep(
      s.run.id,
      {
        book: s.book,
        nextAt: later(s, DATA_RETRY_MS),
        events,
        hold: {
          kind: 'feed',
          cause,
          explanation: `Waiting for fresh prices: ${cause}`,
        },
      },
      s.job({ phase: 'saved', missing }, 'missing_data'),
    );
  }

  /**
   * On the first step of a new day, saves the summary of the day before, with
   * the book that closed it, so it reads ahead of today's decision and a
   * retried step never writes it twice.
   */
  private async closeDay(s: Step) {
    const { book } = s;
    const today = nyDay(s.now);
    if (book.markDay && book.markDay !== today) {
      const weights = await bookWeights(this.market, book).catch(
        (e: unknown) => {
          // The summary still goes out, without the holdings breakdown.
          this.log.warn({
            msg: 'Strategy run weights unavailable for the daily summary',
            runId: s.run.id,
            error: errorName(e),
          });
          return {};
        },
      );
      const summary: StepEvent = {
        type: 'summary',
        payload: { day: book.markDay, equityUsd: book.lastMarkUsd },
        explanation: dailySummary({
          day: book.markDay,
          equityUsd: book.lastMarkUsd ?? 0,
          previousUsd: book.previousCloseUsd,
          startingUsd: 0,
          weights,
          fills: book.dayFills ?? 0,
          skips: book.daySkips ?? 0,
        }),
      };
      book.previousCloseUsd = book.lastMarkUsd;
      book.dayFills = 0;
      book.daySkips = 0;
      book.markDay = today;
      // The step's final save sets the next step; this one only checkpoints.
      await this.steps.saveStep(
        s.run.id,
        { book, nextAt: later(s, 10 * 60_000), events: [summary] },
        s.job({ phase: 'summary' }),
      );
    }
    book.markDay = today;
  }

  /**
   * Today's decision: asks the strategy once a day and records its answer,
   * or picks up a decision recorded by an earlier step whose trades were
   * never saved. Null when there is nothing to trade toward.
   */
  private async decide(
    s: Step,
    prices: Prices,
    events: StepEvent[],
  ): Promise<Decided> {
    const { run, now } = s;
    if (decidedToday(run, now)) return this.unapplied(s);
    const version = await this.versions.getVersionFor(
      run.versionId,
      run.ownerId,
    );
    const ctx: StrategyContext = {
      at: +now,
      closes: prices.closes,
      indexCloses: prices.indexCloses,
      breadthPct: breadth(prices.closes),
    };
    let decision: Decision | null;
    try {
      decision = this.load(version.source).evaluate(
        ctx,
        run.params,
        run.state ?? null,
      );
    } catch (e) {
      events.push({
        type: 'skip',
        payload: { error: e instanceof Error ? e.name : 'StrategyError' },
        explanation: `The strategy could not decide this step. Positions are unchanged. It will try again at its next step.`,
      });
      return NOTHING_TO_TRADE;
    }
    if (!decision) return NOTHING_TO_TRADE;
    const inputs: DecisionInputs = {
      at: now.toISOString(),
      priceMode: priceModeOf(s.refs),
      prices: prices.inputs,
    };
    // Outside the try: a lost lease or a stale state stops the step.
    await this.steps.recordDecision(
      run.id,
      {
        at: now,
        ctx,
        stateIn: run.state ?? null,
        decision,
        paramsRevision: run.paramsRevision,
        inputs,
      },
      s.job({ phase: 'decided', decisionAt: now.toISOString() }),
    );
    s.book.lastDecisionInputs = inputs;
    return { decision, decisionAt: now.toISOString() };
  }

  /** Today's recorded decision when an earlier step failed before saving its trades. */
  private async unapplied(s: Step): Promise<Decided> {
    const at = s.run.lastDecisionAt;
    if (!at || s.book.appliedDecisionAt === at.toISOString())
      return NOTHING_TO_TRADE;
    const last = await this.steps.lastDecision(s.run.id);
    if (!last) return NOTHING_TO_TRADE;
    return {
      decision: {
        targets: last.targets,
        checks: last.checks,
        state: last.stateOut ?? null,
      },
      decisionAt: last.at.toISOString(),
    };
  }

  /**
   * Trades toward the decision, marks the book and checks the run limits,
   * then saves the step; a broken limit sells everything and stops the run.
   * Throws `QuoteUnavailableError` before saving anything when a quote fails.
   */
  private async trade(
    s: Step,
    decision: Decision | null,
    decisionAt: string | null,
    events: StepEvent[],
  ) {
    const { book, run } = s;
    if (decision) {
      await rebalance(
        this.market,
        book,
        s.refs,
        run.limits,
        decision,
        s.now,
        events,
      );
      book.appliedDecisionAt = decisionAt;
    }
    const equity = await bookEquity(this.market, book);
    book.peakUsd = Math.max(book.peakUsd, equity);
    book.lastMarkUsd = equity;
    book.lastMarkAt = s.now.toISOString();
    const stop = checkRun(run.limits, {
      equityUsd: equity,
      peakUsd: book.peakUsd,
      previousCloseUsd: book.previousCloseUsd,
    });
    const tally = {
      decisionAt,
      fills: events.filter((e) => e.type === 'fill').length,
      skips: events.filter((e) => e.type === 'skip').length,
    };
    if (stop) return this.stopAtLimit(s, stop, events, tally);
    return this.steps.saveStep(
      run.id,
      { book, nextAt: later(s, HOUR), events, lift: 'feed' },
      s.job({ phase: 'saved', ...tally }, 'stepped'),
    );
  }

  /** Sells everything; the sale and the stop commit together, with the job's finish. */
  private async stopAtLimit(
    s: Step,
    stop: NonNullable<ReturnType<typeof checkRun>>,
    events: StepEvent[],
    tally: RunJobCheckpoint,
  ) {
    const sold = await sellAll(this.market, s.book, s.refs, s.now, events);
    s.book.lastMarkUsd = toUsd(BigInt(s.book.cashUsdcRaw));
    return this.steps.saveStep(
      s.run.id,
      {
        book: s.book,
        nextAt: later(s, HOUR),
        events,
        lift: 'feed',
        hold: {
          kind: 'limit',
          cause: stop.cause,
          explanation: explainLimitStop(stop.cause, sold),
        },
      },
      s.job(
        {
          phase: 'stopped',
          ...tally,
          fills: events.filter((e) => e.type === 'fill').length,
        },
        'limit_stop',
      ),
    );
  }

  private load(source: string) {
    let s = this.loaded.get(source);
    if (!s) {
      s = this.sandbox.load(source);
      this.loaded.set(source, s);
    }
    return s;
  }
}
