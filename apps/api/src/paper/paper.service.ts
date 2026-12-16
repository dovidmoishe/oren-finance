import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PAPER_MODEL,
  type ObservedPaperQuote,
  type PaperValuation,
} from '../../types/paper';
import type { RateLane } from '../common/rate-limiter';
import { USDC_MINT } from '../config/constants';
import type { Equity, TokenizedEquity } from '../../types/equity';
import { TokensService } from '../tokens/tokens.service';
import { PaperRepository, type PaperRun } from './paper.repository';
import {
  DAY,
  decide,
  history,
  INITIAL,
  orderInput,
  quoteTerms,
  settle,
  type Strategy,
} from './strategy';
import { PAPER_QUOTES, type PaperQuotes } from './quotes';

const hour = 3600000;

/** The stock's most liquid tradable token, which paper fills quote. */
export function paperVariant(
  equity: Pick<Equity, 'variants'>,
  pinnedMint?: string,
): TokenizedEquity | undefined {
  return equity.variants
    .filter(
      (v) =>
        v.tradable &&
        v.mint &&
        v.mint !== USDC_MINT &&
        (!pinnedMint || v.mint === pinnedMint),
    )
    .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))[0];
}

@Injectable()
export class PaperService {
  constructor(
    private readonly runs: PaperRepository,
    private readonly tokens: TokensService,
    @Inject(PAPER_QUOTES) private readonly quotes: PaperQuotes,
  ) {}

  list(owner: string) {
    return this.runs.listByOwner(owner);
  }

  async start(
    owner: string,
    assetId: string,
    strategy: Strategy,
    pinnedMint?: string,
  ) {
    const existing = await this.runs.findByIdentity(owner, assetId, strategy);
    if (existing) return existing;
    const equity = await this.tokens.getStock(assetId);
    const variant = paperVariant(equity, pinnedMint);
    if (!variant || equity.id !== assetId)
      throw new BadRequestException(
        'Choose a supported canonical stock with a tradable token',
      );
    return this.runs.create({
      owner,
      assetId,
      strategy,
      mint: variant.mint,
      book: INITIAL,
    });
  }

  async activity(owner: string, id: string, before?: number) {
    const run = await this.runs.findOwned(owner, id);
    if (!run) throw new NotFoundException();
    const events =
      run.lastBar === null
        ? []
        : await this.runs.events(id, run.lastBar, before);
    const equity = run.liquidationEquityUsdcRaw;
    const net = equity === null ? null : BigInt(equity) - BigInt(INITIAL.cash);
    return {
      run,
      model: PAPER_MODEL,
      performance: {
        valuedAt: run.valuedAt,
        netPnlUsdcRaw: net?.toString() ?? null,
        returnPct:
          net === null
            ? null
            : Number((net * 1000000n) / BigInt(INITIAL.cash)) / 10000,
      },
      events,
    };
  }

  async setActive(owner: string, id: string, active: boolean) {
    const run = await this.runs.setActive(owner, id, active);
    if (!run) throw new NotFoundException();
    return run;
  }

  async tick(scope?: { owner: string; endsAt: number }) {
    const due = await this.runs.due(scope?.owner);
    for (const candidate of due) {
      if (scope && Date.now() >= scope.endsAt) return;
      const run = await this.runs.claim(candidate, 5 * 60000);
      if (!run) continue;
      try {
        await this.observe(run, scope?.endsAt);
      } catch (err) {
        const message =
          err instanceof Error &&
          ['insufficient_recent_daily_bars', 'invalid_daily_bars'].includes(
            err.message,
          )
            ? err.message
            : 'observation_unavailable';
        await this.runs.reschedule(
          run,
          new Date(Date.now() + 15 * 60000),
          message,
        );
      }
    }
  }

  /** A checked paper quote. Workers use the background lane; a user's order waits on priority. */
  async route(
    mint: string,
    side: 'buy' | 'sell',
    amount: bigint,
    lane: RateLane = 'background',
  ) {
    const buy = side === 'buy';
    const requestedAt = Date.now();
    const raw = await this.quotes.getQuote({
      inputMint: buy ? USDC_MINT : mint,
      outputMint: buy ? mint : USDC_MINT,
      amount: amount.toString(),
      slippageBps: PAPER_MODEL.slippageBps,
      lane,
    });
    return {
      ...quoteTerms(raw, mint, side, amount),
      requestedAt,
      receivedAt: Date.now(),
    };
  }

  private async observe(run: PaperRun, endsAt?: number) {
    const asOf = new Date();
    const bars = await this.tokens.getOHLCV(run.assetId, {
      mint: run.mint,
      timeframe: '1D',
      start: new Date(+asOf - 65 * DAY),
      end: asOf,
    });
    const rows = history(bars, +asOf);
    const time = rows[rows.length - 1].time;
    const nextAt = new Date(Date.now() + hour);
    if (run.lastBar !== null && time <= run.lastBar) {
      await this.runs.reschedule(run, nextAt);
      return;
    }
    const signal = decide(run.strategy, rows, run.book);
    const amount = orderInput(signal, run.book);
    let terms: ObservedPaperQuote | null = null;
    let exitMark: ObservedPaperQuote | null = null;
    let error: string | null = null;
    let result: PaperValuation | null = null;
    try {
      if (amount > 0n)
        terms = await this.route(
          run.mint,
          signal === 'buy' ? 'buy' : 'sell',
          amount,
        );
      const fill = settle(run.book, signal, terms);
      if (signal === 'buy') {
        // Price the exit for the acquired quantity before recording the paper purchase.
        exitMark = await this.route(
          run.mint,
          'sell',
          BigInt(fill.book.position),
        );
        fill.liquidationEquityUsdcRaw = settle(
          fill.book,
          'hold',
          exitMark,
        ).liquidationEquityUsdcRaw;
      }
      if (terms && Date.now() - terms.requestedAt > 30000)
        throw new Error('stale_quote');
      result = fill;
    } catch (cause) {
      error =
        cause instanceof Error &&
        [
          'stale_quote',
          'invalid_route_terms',
          'invalid_route_output',
          'output_below_precision',
          'insufficient_paper_cash',
        ].includes(cause.message)
          ? cause.message
          : 'route_or_fill_unavailable';
    }
    const observedAt = new Date();
    if (endsAt !== undefined && +observedAt >= endsAt) return;
    await this.runs.recordObservation(
      run,
      {
        book: result?.book ?? run.book,
        liquidationEquityUsdcRaw:
          result?.liquidationEquityUsdcRaw ??
          (run.book.position === '0' ? run.book.cash : null),
        valuedAt: result || run.book.position === '0' ? observedAt : null,
        lastBar: time,
        nextAt,
        lastError: error,
      },
      {
        barTime: time,
        observedAt,
        evidence: {
          mode: 'paper',
          modelVersion: PAPER_MODEL.version,
          source: 'tokens-1D / Jupiter ExactIn',
          strategy: run.strategy,
          mint: run.mint,
          asOf: asOf.toISOString(),
          rows,
          before: run.book,
          signal,
          terms,
          exitMark,
          result,
          error,
        },
      },
    );
  }
}
