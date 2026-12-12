import { Injectable } from '@nestjs/common';
import { usMarketSession } from '../market/us-market-session';
import { TokensService } from '../tokens/tokens.service';
import type { Equity } from '../../types/equity';
import {
  PAPER_MODEL,
  type PaperBar,
  type PaperResearch,
  type PaperSignal,
} from '../../types/paper';
import {
  accountPolicy,
  type MarketBook,
  type MarketObservation,
  type MarketRound,
  type PaperBarSource,
  type ScanSetup,
  type ScreenRow,
  type SwitchReading,
} from '../../types/paper-market';
import { STOCK_FEED_SOURCE } from './market-data';
import {
  HOUR,
  exitGuard,
  exitLevels,
  guardExit,
  history,
  settle,
} from './strategy';
import {
  SWING_POLICY,
  analyze,
  entryBudget,
  entrySignal,
  rankSetups,
  reviewable,
  roundTripBps,
  rulesChoice,
  setupEvidence,
  signalBars,
  type EntryRule,
} from './swing';
import {
  MarketBenchmarkRepository,
  type BenchmarkAccount,
} from './market-benchmark.repository';
import { PaperService } from './paper.service';
import { PaperResearchAgent } from './paper-research';

import { FINAL_HOUR, cohort } from './market-benchmark.constants';
import { MarketScanner, barError, latestClose } from './market-scan';

const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);
const MIN_ENTRY = 1_000_000n;

type Account = BenchmarkAccount;
type Holding = MarketBook['positions'][string];
const KNOWN_ERRORS = new Set([
  'stale_quote',
  'no_tradable_variant',
  'invalid_route_terms',
  'invalid_route_output',
  'insufficient_paper_cash',
]);
const observationError = (err: unknown) =>
  err instanceof Error && KNOWN_ERRORS.has(err.message)
    ? err.message
    : 'observation_unavailable';
/** The signal-timeframe candle a review decided on. */
const decisionBar = (rows: PaperBar[], hourlyRows: PaperBar[]) =>
  signalBars(SWING_POLICY, { daily: rows, hourly: hourlyRows }).at(-1)!.time;

export const startingBook = (): MarketBook => ({
  cash: PAPER_MODEL.startingUsdcRaw,
  positions: {},
});

@Injectable()
export class MarketBenchmark {
  /** Review time. Tests pin it to a session hour; epochs always follow the real clock. */
  clock: () => Date = () => new Date();
  constructor(
    private readonly store: MarketBenchmarkRepository,
    private readonly scanner: MarketScanner,
    private readonly tokens: TokensService,
    private readonly paper: PaperService,
    private readonly agent: PaperResearchAgent,
  ) {}

  async poll() {
    await this.store.fund(cohort, startingBook);
    const due = await this.store.due(cohort, FINAL_HOUR);
    for (const account of due) {
      const epoch = Math.min(
        FINAL_HOUR,
        Math.floor((Date.now() - +account.startedAt) / HOUR),
      );
      if (epoch <= account.epoch) continue;
      const claimed = await this.store.claim(
        account,
        new Date(Date.now() + 15 * 60000),
      );
      if (!claimed) continue;
      try {
        const round = await this.evaluate(claimed, epoch);
        if (
          epoch < FINAL_HOUR &&
          Date.now() >= +claimed.startedAt + (epoch + 1) * HOUR
        )
          throw new Error('round_expired');
        await this.store.saveRound(claimed, {
          epoch,
          state: claimed.state,
          rounds: [...claimed.rounds, round],
          nextAt: new Date(
            +claimed.startedAt + Math.min(FINAL_HOUR, epoch + 1) * HOUR,
          ),
        });
      } catch {
        // Documented fallback: the round is retried in five minutes, and the
        // report shows the account's lastError meanwhile.
        await this.store.deferRound(
          claimed,
          'market_round_unavailable',
          new Date(Date.now() + 5 * 60000),
        );
      }
    }
  }

  /**
   * Review a holding: deterministic exits on fresh candles, otherwise the
   * live sale quote against the holding's guard. No model call. Returns the
   * holding's marked value, zero once sold.
   */
  private async reviewHolding(
    book: MarketBook,
    asset: string,
    holding: Holding,
    obs: MarketObservation,
    epoch: number,
    asOf: Date,
  ): Promise<bigint> {
    const local = { cash: book.cash, position: holding.quantity };
    let signal: PaperSignal = 'hold';
    let fresh: {
      daily: PaperBar[];
      signal: PaperBar[];
      bar: number;
      price: number;
      source: PaperBarSource;
    } | null = null;
    if (epoch < FINAL_HOUR) {
      try {
        let equity: Equity | null = null;
        try {
          equity = await this.tokens.getStock(asset);
        } catch {
          // A holding keeps its mint, so it stays reviewable without asset detail.
        }
        const bars = await this.scanner.reviewBars(
          asset,
          holding.mint,
          equity?.canonicalMarketSource === STOCK_FEED_SOURCE,
          asOf,
        );
        obs.source = bars.source;
        if (bars.session) obs.session = bars.session;
        if (bars.dropped) obs.droppedBars = bars.dropped;
        if (!bars.candles) obs.marketClosed = true;
        else {
          obs.rows = history(bars.candles.daily, +asOf);
          obs.hourlyRows = history(bars.candles.hourly, +asOf, 'hourly');
          const bar = decisionBar(obs.rows, obs.hourlyRows);
          // A candle already decided on keeps the earlier guard, so a stale price never drags the stop down.
          obs.repeatedBar = bar <= (holding.decidedBar ?? -Infinity);
          if (!obs.repeatedBar) {
            const series = signalBars(SWING_POLICY, {
              daily: obs.rows,
              hourly: obs.hourlyRows,
            });
            const analysis = analyze(obs.rows, series, {
              entryRule: holding.entryRule,
            });
            obs.analysis = analysis;
            if (analysis.riskExit) signal = 'sell';
            fresh = {
              daily: obs.rows,
              signal: series,
              bar,
              price: latestClose(bars.candles.hourly),
              source: bars.source,
            };
          }
        }
      } catch (err) {
        obs.error = barError(err);
      }
    }
    const terms = await this.paper.route(
      holding.mint,
      'sell',
      BigInt(holding.quantity),
    );
    obs.terms = terms;
    // Without a fresh decision (market closed, stale or missing candles, or a
    // candle already decided on), the live sale quote is checked against the guard.
    const hit =
      signal === 'hold' && !fresh && epoch < FINAL_HOUR
        ? guardExit(holding.guard, terms.quotedOutput)
        : null;
    if (hit) {
      signal = 'sell';
      obs.guardExit = hit;
    }
    obs.signal = signal;
    const fill = settle(local, signal, terms);
    if (Date.now() - terms.requestedAt > 30000) throw new Error('stale_quote');
    book.cash = fill.book.cash;
    obs.filled = signal === 'sell';
    if (signal === 'sell') {
      delete book.positions[asset];
      obs.mark = '0';
      return 0n;
    }
    const mark =
      BigInt(fill.liquidationEquityUsdcRaw!) - BigInt(fill.book.cash);
    obs.mark = mark.toString();
    if (fresh) {
      const guard = exitGuard(
        exitLevels(fresh.daily, fresh.signal, holding.entryRule),
        fresh.price,
        terms.quotedOutput,
        fresh.source,
        new Date(),
      );
      book.positions[asset] = {
        ...holding,
        ...(guard ? { guard } : {}),
        decidedBar: fresh.bar,
      };
    }
    return mark;
  }

  /** An earlier review of the same setup candle by this account, reused instead of asking again. */
  private earlierReview(
    account: Account,
    asset: string,
    bar: number,
  ): PaperResearch | undefined {
    for (const round of account.rounds.slice(-24).reverse())
      for (const obs of round.observations ?? [])
        if (
          obs.asset === asset &&
          obs.research &&
          !obs.research.error &&
          obs.rows &&
          obs.hourlyRows &&
          decisionBar(obs.rows, obs.hourlyRows) === bar
        )
          return obs.research;
    return undefined;
  }

  /**
   * The decision an account would make on a setup the market switch blocked,
   * recorded and never traded. An AI account reuses its earlier review of the
   * same candle, so a blocked setup costs one model call per account.
   */
  private async shadowReview(
    account: Account,
    asset: string,
    setup: ScanSetup,
    obs: MarketObservation,
  ) {
    const { analysis, rows, hourlyRows } = setup;
    if (accountPolicy(account.accountId) === 'rules') {
      obs.research = {
        version: SWING_POLICY.version,
        model: 'rules',
        rationale:
          'Rules baseline: would take the top-ranked setup; the market switch is off, so nothing is bought.',
        selected: rulesChoice(analysis),
      };
    } else {
      const earlier = this.earlierReview(
        account,
        asset,
        decisionBar(rows, hourlyRows),
      );
      if (earlier) obs.repeatedBar = true;
      obs.research =
        earlier ??
        (await this.agent.review(
          setupEvidence(rows, hourlyRows, analysis, SWING_POLICY, setup.market),
        ));
    }
    obs.signal = entrySignal(analysis, obs.research.selected ?? 'cash');
  }

  private async enter(
    account: Account,
    book: MarketBook,
    asset: string,
    setup: ScanSetup,
    obs: MarketObservation,
    equity: bigint,
  ): Promise<bigint> {
    const { analysis, rows, hourlyRows, mint } = setup;
    let choice: EntryRule | 'cash';
    if (accountPolicy(account.accountId) === 'rules') {
      choice = rulesChoice(analysis);
      obs.research = {
        version: SWING_POLICY.version,
        model: 'rules',
        rationale:
          'Rules baseline: takes the top-ranked setup without a model review.',
        selected: choice,
      };
    } else {
      const bar = decisionBar(rows, hourlyRows);
      const earlier = this.earlierReview(account, asset, bar);
      if (earlier) obs.repeatedBar = true;
      obs.research =
        earlier ??
        (await this.agent.review(
          setupEvidence(rows, hourlyRows, analysis, SWING_POLICY, setup.market),
        ));
      choice = obs.research.selected ?? 'cash';
    }
    obs.signal = entrySignal(analysis, choice);
    obs.filled = false;
    if (obs.signal !== 'buy' || choice === 'cash') return 0n;
    const budget = entryBudget(BigInt(book.cash), equity, FEE, SWING_POLICY);
    if (budget < MIN_ENTRY) {
      obs.signal = 'hold';
      obs.error = 'insufficient_paper_cash';
      return 0n;
    }
    const terms = await this.paper.route(mint, 'buy', budget);
    obs.terms = terms;
    const fill = settle(
      { cash: book.cash, position: '0' },
      'buy',
      terms,
      budget,
    );
    const exit = await this.paper.route(
      mint,
      'sell',
      BigInt(fill.book.position),
    );
    obs.exit = exit;
    obs.roundTripBps = roundTripBps(budget, BigInt(exit.quotedOutput));
    if (obs.roundTripBps > SWING_POLICY.maxRoundTripBps) {
      obs.signal = 'hold';
      obs.error = 'spread_too_wide';
      return 0n;
    }
    if (Date.now() - terms.requestedAt > 30000) throw new Error('stale_quote');
    const mark =
      BigInt(settle(fill.book, 'hold', exit).liquidationEquityUsdcRaw!) -
      BigInt(fill.book.cash);
    book.cash = fill.book.cash;
    const guard = exitGuard(
      exitLevels(
        rows,
        signalBars(SWING_POLICY, { daily: rows, hourly: hourlyRows }),
        choice,
      ),
      setup.price,
      exit.quotedOutput,
      setup.source,
      new Date(),
    );
    book.positions[asset] = {
      mint,
      quantity: fill.book.position,
      entryRule: choice,
      ...(guard ? { guard } : {}),
      decidedBar: decisionBar(rows, hourlyRows),
    };
    obs.filled = true;
    obs.mark = mark.toString();
    return mark;
  }

  private async evaluate(
    account: Account,
    epoch: number,
  ): Promise<MarketRound> {
    const book = account.state;
    const asOf = this.clock();
    const round: MarketRound = {
      epoch,
      at: asOf.toISOString(),
      method: SWING_POLICY.version,
      universeSize: 0,
      candidates: [],
      observations: [],
      equityRaw: null,
      cashRaw: book.cash,
    };
    let marked = 0n,
      complete = true;
    // Holdings first: exits free cash and their marks size any new entry.
    for (const [asset, holding] of Object.entries(book.positions)) {
      const obs: MarketObservation = { asset, mint: holding.mint };
      round.observations.push(obs);
      try {
        marked += await this.reviewHolding(
          book,
          asset,
          holding,
          obs,
          epoch,
          asOf,
        );
      } catch (err) {
        obs.error = observationError(err);
        complete = false;
      }
    }
    if (
      epoch < FINAL_HOUR &&
      usMarketSession(asOf).regular &&
      Object.keys(book.positions).length < SWING_POLICY.maxPositions
    ) {
      let universe: ScreenRow[] = [];
      let reading: SwitchReading | null = null;
      try {
        ({ universe, market: reading } = await this.scanner.scan(
          Math.floor(+asOf / HOUR),
          asOf,
        ));
        round.screenEpoch = Math.floor(+asOf / HOUR);
      } catch {
        round.screenError = 'scan_unavailable';
      }
      const ranked = rankSetups(
        universe
          .filter((r) => r.setup)
          .map((r) => ({
            asset: r.id,
            analysis: r.setup!.analysis,
            setup: r.setup!,
          })),
      );
      round.universeSize = universe.filter((r) => r.setup || r.skipped).length;
      round.candidates = ranked.map((s) => s.asset);
      const held = new Set(Object.keys(book.positions));
      const equity = complete ? BigInt(book.cash) + marked : BigInt(book.cash);
      // The market switch is a property of the scan. Scans before readings were
      // stored carry it only on their setups.
      const switchOff = reading
        ? !reading.on
        : ranked.some((s) => s.setup.switchOn === false);
      if (SWING_POLICY.regime && (reading || ranked.length))
        round.marketSwitch = switchOff ? 'off' : 'on';
      if (reading) round.switchReading = reading;
      const picks = reviewable(ranked, held, held.size, SWING_POLICY);
      // While the switch is off, every account still reviews the setups it
      // would have, so traders can be compared; nothing is traded.
      if (switchOff) {
        for (const pick of picks) {
          const obs: MarketObservation = {
            asset: pick.asset,
            mint: pick.setup.mint,
            source: pick.setup.source,
            session: 'regular',
            rows: pick.setup.rows,
            hourlyRows: pick.setup.hourlyRows,
            analysis: pick.setup.analysis,
            shadow: true,
            price: pick.setup.price,
          };
          round.observations.push(obs);
          try {
            await this.shadowReview(account, pick.asset, pick.setup, obs);
          } catch (err) {
            obs.error = observationError(err);
          }
          obs.filled = false;
        }
      }
      for (const pick of switchOff ? [] : picks) {
        const obs: MarketObservation = {
          asset: pick.asset,
          mint: pick.setup.mint,
          source: pick.setup.source,
          session: 'regular',
          rows: pick.setup.rows,
          hourlyRows: pick.setup.hourlyRows,
          analysis: pick.setup.analysis,
        };
        round.observations.push(obs);
        try {
          marked += await this.enter(
            account,
            book,
            pick.asset,
            pick.setup,
            obs,
            equity,
          );
        } catch (err) {
          obs.error = observationError(err);
          obs.filled = false;
        }
      }
    }
    round.cashRaw = book.cash;
    round.equityRaw = complete ? (BigInt(book.cash) + marked).toString() : null;
    return round;
  }
}
