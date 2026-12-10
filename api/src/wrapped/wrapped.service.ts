import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  Wrapped,
  WrappedAddressResponse,
  WrappedChoices,
  WrappedFeature,
  WrappedFeaturedResponse,
  WrappedFees,
  WrappedHolding,
  WrappedKind,
  WrappedPlay,
  WrappedPrivateStats,
  WrappedRanks,
  WrappedStats,
  WrappedStatusResponse,
} from '../../types/wrapped';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  PrivyWalletAuth,
  type AuthCredentials,
} from '../auth/privy-wallet-auth';
import { InvalidWalletAddressError } from '../common/errors/provider.errors';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { PortfolioService } from '../portfolio/portfolio.service';
import {
  WrappedRepository,
  type WrappedIdentity,
  type WrappedRow,
} from './wrapped.repository';
import { heldAssets, type SolPriceAt } from './wrapped.pnl';
import {
  WrappedPersonaWriter,
  type PersonaWriting,
} from './wrapped.persona-writer';
import { WrappedPrices } from './wrapped.prices';
import { WrappedScanner, type FeePaid } from './wrapped.scanner';
import {
  computeStats,
  localYear,
  safeTimeZone,
  topHoldings,
  yearStart,
  type StockTrade,
} from './wrapped.stats';
import {
  ADDRESS_LOOKUP_LIMIT_MESSAGE,
  hashLookupIp,
  LOOKUP_FAIL_COOLDOWN_MS,
  LOOKUP_IP_PEPPER,
  LOOKUP_MAX_ACTIVE_BUILDS,
  lookupLimitKey,
  WRAPPED_LOOKUP_OWNER,
} from './wrapped.address-limit';
import { WSOL_MINT } from './wrapped.trades';

/** A build with no progress for this long died with its process and may be restarted. */
export const BUILD_STALE_MS = 5 * 60_000;
/** A whole build (scan, lookups, prices) must finish within this, well before it looks dead. */
export const BUILD_DEADLINE_MS = 4.5 * 60_000;
/** A finished card is reused for this long; after that, asking again rescans. */
export const REBUILD_AFTER_MS = 6 * 60 * 60_000;
/** Scans running at once in one API process; each reads up to thousands of transactions. */
export const MAX_ACTIVE_BUILDS = 4;
const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;
/** Below this many cards of a kind, a "top X%" would mean little. */
export const MIN_RANKED_CARDS = 20;
/** Below this many cards sharing a number one, its "top X%" would mean little. */
export const MIN_ASSET_FANS = 10;
/** Ranks are read at most this often per card and kind. */
export const RANK_CACHE_MS = 60_000;
const walletPipe = new WalletAddressPipe();

@Injectable()
export class WrappedService {
  private readonly logger = new Logger(WrappedService.name);
  /**
   * Builds running in this process, by card id. Keyed by card, not wallet: a card deleted
   * mid-build leaves its build running out, and must not block a new card for the wallet.
   */
  private readonly inFlight = new Map<string, Promise<void>>();
  /** Pasted-address builds. Counted apart from signed-in builds. */
  private readonly lookupInFlight = new Map<string, Promise<void>>();
  private lookupReserved = 0;
  /**
   * Builds that passed the capacity check and are still writing their card. Counted
   * before the write is awaited, so a burst of requests can't all pass the check at once.
   */
  private reserved = 0;
  private readonly rankCache = new Map<
    string,
    { at: number; ranks: WrappedRanks }
  >();

  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly cards: WrappedRepository,
    private readonly scanner: WrappedScanner,
    private readonly portfolio: PortfolioService,
    private readonly prices: WrappedPrices,
    private readonly personaWriter: WrappedPersonaWriter,
    @Optional() @Inject(APP_ENV) private readonly env?: AppEnv,
  ) {}

  /** Starts a build for one of the user's wallets, or returns the card it already has. */
  async create(
    authorization: AuthCredentials,
    body: unknown,
  ): Promise<WrappedStatusResponse> {
    const input = (body ?? {}) as { wallet?: unknown; timeZone?: unknown };
    if (typeof input.wallet !== 'string')
      throw new BadRequestException('Pick a wallet.');
    const wallet = walletPipe.transform(input.wallet);
    const timeZone = safeTimeZone(input.timeZone);
    const { userId, x } = await this.auth.requireWalletWithX(
      authorization,
      wallet,
    );
    const year = currentYear(timeZone);

    const found = await this.cards.findActiveByWallet(wallet, year, 'owner');
    // A pasted-address card is a different row. Reusing it would publish this
    // account's name on the link that was already handed out.
    const existing =
      found && found.privyUserId !== WRAPPED_LOOKUP_OWNER ? found : undefined;
    if (
      existing &&
      (this.inFlight.has(existing.id) || !canStart(existing, userId))
    )
      return this.status(existing);
    if (this.inFlight.size + this.reserved >= MAX_ACTIVE_BUILDS)
      throw new ServiceUnavailableException(
        'Wrapped is busy. Try again shortly.',
      );

    // Hold a slot before the first await; it passes to the build or is given back.
    this.reserved += 1;
    let row: WrappedRow | undefined;
    try {
      const identity = identityFrom(x);
      row = existing
        ? await this.cards.restart(
            existing.id,
            existing.updatedAt,
            userId,
            identity,
          )
        : await this.cards.insertBuilding({
            id: randomBytes(9).toString('base64url'),
            privyUserId: userId,
            wallet,
            year,
            ...identity,
          });
    } finally {
      this.reserved -= 1;
    }
    // Another request or replica started it first.
    if (!row || this.inFlight.has(row.id))
      return this.status(
        await this.cards.findActiveByWallet(wallet, year, 'owner'),
      );

    const started = row;
    const build = this.build(started, timeZone).finally(() =>
      this.inFlight.delete(started.id),
    );
    this.inFlight.set(started.id, build);
    return { status: 'building', scanned: 0, total: null };
  }

  /**
   * Public Wrapped for a pasted address. On-chain stats only, from a lookup card
   * that is never an owner's card. Days are UTC. Claiming and scanning happen
   * here, on POST, and never on the status read.
   */
  async lookup(ip: string, body: unknown): Promise<WrappedAddressResponse> {
    const wallet = this.lookupWallet(body);
    const kind = this.lookupKind(body);
    const pepper = this.lookupPepper();
    const year = currentYear('UTC');
    const found = await this.cards.findActiveByWallet(wallet, year, 'lookup');
    const existing =
      found?.privyUserId === WRAPPED_LOOKUP_OWNER ? found : undefined;
    const restart =
      !!existing &&
      !this.lookupInFlight.has(existing.id) &&
      canRestartLookup(existing);
    const start = !existing || restart;
    if (start && !this.reserveLookup())
      throw new ServiceUnavailableException(
        'Wrapped is busy. Try again shortly.',
      );
    let row: WrappedRow | undefined;
    let handoff = false;
    try {
      const gate = await this.cards.beginAddressLookup({
        ipHash: hashLookupIp(lookupLimitKey(ip), pepper),
        wallet,
        scan: start,
        budget: this.env?.WRAPPED_LOOKUP_SCANS_PER_HOUR ?? 30,
      });
      if (gate === 'limited')
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: ADDRESS_LOOKUP_LIMIT_MESSAGE,
            error: 'ADDRESS_LOOKUP_LIMIT',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      if (gate === 'busy')
        throw new ServiceUnavailableException(
          'Wrapped is busy. Try again shortly.',
        );
      await this.cards.pruneAddressLookups().catch((error: unknown) => {
        this.logger.warn(`Wrapped lookup prune skipped: ${message(error)}`);
      });
      if (existing && !restart) return this.addressStatus(existing, kind);
      const identity = { name: null, username: null, avatarUrl: null };
      row = existing
        ? await this.cards.restart(
            existing.id,
            existing.updatedAt,
            WRAPPED_LOOKUP_OWNER,
            identity,
          )
        : await this.cards.insertBuilding({
            id: randomBytes(9).toString('base64url'),
            privyUserId: WRAPPED_LOOKUP_OWNER,
            wallet,
            year,
            ...identity,
          });
      if (!row || this.lookupInFlight.has(row.id)) {
        const current =
          row ?? (await this.cards.findActiveByWallet(wallet, year, 'lookup'));
        if (!current || current.privyUserId !== WRAPPED_LOOKUP_OWNER)
          throw new ServiceUnavailableException(
            'Wrapped is busy. Try again shortly.',
          );
        return this.addressStatus(current, kind);
      }
      handoff = true;
    } finally {
      // The reservation is only the gap before the build is in lookupInFlight.
      if (start) this.lookupReserved -= 1;
    }
    const started = row;
    if (!handoff || !started)
      throw new ServiceUnavailableException(
        'Wrapped is busy. Try again shortly.',
      );
    const build = this.build(started, 'UTC').finally(() =>
      this.lookupInFlight.delete(started.id),
    );
    this.lookupInFlight.set(started.id, build);
    return { status: 'building', token: started.id, scanned: 0, total: null };
  }

  /** Status of a lookup card. No claim, no scan, and no owner card. */
  async readLookup(
    id: string,
    kind?: unknown,
  ): Promise<WrappedAddressResponse> {
    const wanted = this.lookupKind({ kind });
    if (!ID_PATTERN.test(id)) throw new NotFoundException('Wrapped not found');
    const row = await this.cards.findActive(id);
    if (!row || row.privyUserId !== WRAPPED_LOOKUP_OWNER)
      throw new NotFoundException('Wrapped not found');
    return this.addressStatus(row, wanted);
  }

  /** The signed-in owner's view of a wallet's card for this year. */
  async mine(
    authorization: AuthCredentials,
    wallet: string,
    timeZone?: unknown,
  ): Promise<WrappedStatusResponse> {
    await this.auth.requireWallet(authorization, wallet);
    return this.status(
      await this.cards.findActiveByWallet(
        wallet,
        currentYear(safeTimeZone(timeZone)),
        'owner',
      ),
    );
  }

  /** Public, for the share page. A rebuilding card keeps showing its last stats. */
  /**
   * The Wrapped page's featured cards for a year (this year by default). Each pick shows
   * the view it names; a pick whose card no longer has that view is skipped.
   */
  async featured(year?: unknown): Promise<WrappedFeaturedResponse> {
    const wanted =
      year === undefined || year === ''
        ? new Date().getUTCFullYear()
        : Number(year);
    if (!Number.isInteger(wanted) || wanted < 2020 || wanted > 2100)
      throw new BadRequestException('year must be a year such as 2026');
    const picks = await this.cards.featured(wanted);
    const features: WrappedFeature[] = [];
    for (const pick of picks) {
      if (!views(pick.card)[pick.kind]) continue;
      features.push({
        section: pick.section,
        ...(pick.title ? { title: pick.title } : {}),
        // The pick's kind, not the owner's last choice; never the private amounts.
        wrapped: toWrapped({ ...pick.card, kind: pick.kind }),
      });
    }
    return { year: wanted, features };
  }

  async get(id: string, kind?: unknown): Promise<Wrapped> {
    if (kind !== undefined && kind !== 'stocks' && kind !== 'crypto')
      throw new BadRequestException('kind must be stocks or crypto');
    const wanted: WrappedKind | undefined =
      kind === 'crypto' ? 'crypto' : kind === 'stocks' ? 'stocks' : undefined;
    const row = ID_PATTERN.test(id)
      ? await this.cards.findActive(id)
      : undefined;
    const chosen = row ? chosenView(row) : null;
    if (!row || !chosen) throw new NotFoundException('Wrapped not found');
    // A pasted-address card can share either kind it actually has. An owner
    // card's other kind stays behind the signed-in private read.
    const shareableLookup = lookupShareId(row) !== undefined;
    if (wanted && !views(row)[wanted])
      throw new NotFoundException('Wrapped not found');
    if (wanted && wanted !== chosen.stats.kind && !shareableLookup)
      throw new NotFoundException('Wrapped not found');
    const shown = wanted && shareableLookup ? { ...row, kind: wanted } : row;
    const view = (wanted && shareableLookup ? views(row)[wanted] : chosen)!;
    return { ...toWrapped(shown), ranks: await this.ranks(shown, view) };
  }

  /**
   * The owner's full view of one kind, dollar figures included, so the web server can
   * draw their private scenes (PnL, plays) as images when they ask to share one.
   * `kind` defaults to the one they chose.
   */
  async privateView(
    authorization: AuthCredentials,
    id: string,
    kind?: unknown,
  ): Promise<{ stats: WrappedStats; private: WrappedPrivateStats }> {
    if (kind !== undefined && kind !== 'stocks' && kind !== 'crypto')
      throw new BadRequestException('kind must be stocks or crypto');
    const userId = await this.auth.requireSession(authorization);
    const row = ID_PATTERN.test(id)
      ? await this.cards.findActive(id)
      : undefined;
    if (!row || row.privyUserId !== userId)
      throw new NotFoundException('Wrapped not found');
    const view = kind ? views(row)[kind] : chosenView(row);
    if (!view) throw new NotFoundException('Wrapped not found');
    return view;
  }

  /**
   * The owner's choices: `kind` picks the stocks or crypto story, `shareAmounts` puts
   * dollar figures on the public card. Either or both. Returns the owner's view.
   */
  async update(
    authorization: AuthCredentials,
    id: string,
    body: unknown,
  ): Promise<WrappedStatusResponse> {
    const input = (body ?? {}) as { kind?: unknown; shareAmounts?: unknown };
    const changes: { kind?: WrappedKind; shareAmounts?: boolean } = {};
    if (input.kind !== undefined) {
      if (input.kind !== 'stocks' && input.kind !== 'crypto')
        throw new BadRequestException('kind must be stocks or crypto');
      changes.kind = input.kind;
    }
    if (input.shareAmounts !== undefined) {
      if (typeof input.shareAmounts !== 'boolean')
        throw new BadRequestException('shareAmounts must be true or false');
      changes.shareAmounts = input.shareAmounts;
    }
    if (changes.kind === undefined && changes.shareAmounts === undefined)
      throw new BadRequestException('Nothing to change');
    // Works for wallet-only accounts too: the X account is optional here.
    const userId = await this.auth.requireSession(authorization);
    const current = ID_PATTERN.test(id)
      ? await this.cards.findActive(id)
      : undefined;
    if (!current || current.privyUserId !== userId)
      throw new NotFoundException('Wrapped not found');
    if (changes.kind && !views(current)[changes.kind])
      throw new BadRequestException(
        changes.kind === 'crypto'
          ? 'This wallet has no crypto trades this year.'
          : 'This wallet has no stock trades this year.',
      );
    const row = await this.cards.updateChoices(id, userId, changes);
    if (!row) throw new NotFoundException('Wrapped not found');
    return this.status(row);
  }

  /** Public-safe status. Dollar figures, X identity and the account id stay off it. */
  private async addressStatus(
    row: WrappedRow,
    kind?: WrappedKind,
  ): Promise<WrappedAddressResponse> {
    const token = row.id;
    if (row.status === 'building') {
      return isStale(row)
        ? { status: 'failed', token }
        : { status: 'building', token, scanned: row.scanned, total: row.total };
    }
    if (row.status === 'empty')
      return { status: 'empty', token, year: row.year };
    if (row.status !== 'ready') return { status: 'failed', token };
    const view = kind ? views(row)[kind] : chosenView(row);
    if (!view) {
      throw new BadRequestException(
        kind === 'crypto'
          ? 'This wallet has no crypto trades this year.'
          : 'This wallet has no stock trades this year.',
      );
    }
    const ranks = await this.ranks(row, view);
    const shareId = lookupShareId(row);
    return {
      status: 'ready',
      token,
      choices: choices(row),
      wrapped: {
        walletShort: `${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}`,
        stats: view.stats,
        ...(ranks ? { ranks } : {}),
        createdAt: row.createdAt.toISOString(),
        ...(shareId ? { shareId, number: row.serial } : {}),
      },
    };
  }

  /** The owner's status, with ranks on a ready card. */
  private async status(
    row: WrappedRow | undefined,
  ): Promise<WrappedStatusResponse> {
    const status = toStatus(row);
    if (status.status !== 'ready' || !row) return status;
    return {
      ...status,
      wrapped: { ...status.wrapped, ranks: await this.ranks(row) },
    };
  }

  /**
   * Where the card's chosen view sits among everyone's. Fails soft: without the counts
   * the card simply has no ranks.
   */
  private async ranks(
    row: WrappedRow,
    view = chosenView(row),
  ): Promise<WrappedRanks | undefined> {
    if (!view) return undefined;
    const key = `${row.id}:${view.stats.kind}`;
    const cached = this.rankCache.get(key);
    if (cached && Date.now() - cached.at < RANK_CACHE_MS) return cached.ranks;
    try {
      const top = view.stats.topStocks[0];
      const counts = await this.cards.rankCounts({
        kind: view.stats.kind,
        year: row.year,
        trades: view.stats.trades,
        topAssetId: top?.assetId,
        topAssetTrades: top?.trades,
      });
      const ranks = toRanks(
        counts,
        !!top,
        row.privyUserId === WRAPPED_LOOKUP_OWNER,
      );
      if (this.rankCache.size > 5_000) this.rankCache.clear();
      this.rankCache.set(key, { at: Date.now(), ranks });
      return ranks;
    } catch (error) {
      this.logger.warn(`Wrapped ranks unavailable: ${message(error)}`);
      return undefined;
    }
  }

  async remove(authorization: AuthCredentials, id: string) {
    const userId = await this.auth.requireSession(authorization);
    if (!ID_PATTERN.test(id) || !(await this.cards.deleteOwned(id, userId)))
      throw new NotFoundException('Wrapped not found');
    return { ok: true as const };
  }

  /** Resolves when every build started by this process has finished. */
  async drain(): Promise<void> {
    while (this.inFlight.size || this.lookupInFlight.size)
      await Promise.all([
        ...this.inFlight.values(),
        ...this.lookupInFlight.values(),
      ]);
  }

  /** A slot for one anonymous scan. Signed-in builds do not use this counter. */
  private reserveLookup(): boolean {
    if (
      this.lookupInFlight.size + this.lookupReserved >=
      LOOKUP_MAX_ACTIVE_BUILDS
    )
      return false;
    this.lookupReserved += 1;
    return true;
  }

  /** Production without a hash key refuses the path. Other environments use a dev pepper. */
  private lookupPepper(): string {
    const key = this.env?.GROWTH_HASH_KEY?.trim();
    if (key) return key;
    if (this.env?.DEPLOYMENT_ENV === 'production')
      throw new ServiceUnavailableException('Wrapped lookup is unavailable.');
    return LOOKUP_IP_PEPPER;
  }

  private lookupWallet(body: unknown): string {
    const wallet = (body as { wallet?: unknown } | null)?.wallet;
    if (typeof wallet !== 'string')
      throw new BadRequestException('Enter a Solana address.');
    try {
      return walletPipe.transform(wallet);
    } catch (error) {
      if (error instanceof InvalidWalletAddressError)
        throw new BadRequestException('Enter a Solana address.');
      throw error;
    }
  }

  private lookupKind(body: unknown): WrappedKind | undefined {
    const kind = (body as { kind?: unknown } | null)?.kind;
    if (kind === undefined) return undefined;
    if (kind !== 'stocks' && kind !== 'crypto')
      throw new BadRequestException('kind must be stocks or crypto');
    return kind;
  }

  private async build(row: WrappedRow, timeZone: string): Promise<void> {
    const buildId = row.buildId ?? '';
    const deadline = Date.now() + BUILD_DEADLINE_MS;
    // Each step after the scan marks the build alive and must finish before the deadline.
    const step = async <T>(work: () => Promise<T>): Promise<T> => {
      if (Date.now() > deadline)
        throw new Error('Wrapped build ran out of time');
      await this.cards.progress(row.id, buildId).catch((error) => {
        this.logger.warn(`Wrapped progress not saved: ${message(error)}`);
      });
      return beforeDeadline(work(), deadline);
    };
    // The year runs from the owner's local Jan 1, so days and months match the card.
    const since = yearStart(row.year, timeZone);
    const inYear = (at: number) => localYear(at, timeZone) === row.year;
    try {
      const scanned = await this.scanner.scan(row.wallet, {
        since: new Date(since),
        deadline,
        onProgress: (scanned, total) =>
          this.cards
            .progress(row.id, buildId, { scanned, total })
            .catch((error) => {
              this.logger.warn(`Wrapped progress not saved: ${message(error)}`);
            }),
      });
      const scan = {
        ...scanned,
        trades: scanned.trades.filter((trade) => inYear(trade.at)),
        cryptoTrades: scanned.cryptoTrades.filter((trade) => inYear(trade.at)),
        fees: scanned.fees.filter((fee) => inYear(fee.at)),
      };
      if (!scan.trades.length && !scan.cryptoTrades.length) {
        // A year's history only grows, so a card that had trades and now has none means
        // a data source failed. Keep the last stats rather than wiping a shared card.
        if (views(row).stocks || views(row).crypto)
          throw new Error('scan found no trades on a card that had some');
        await this.cards.finish(row.id, buildId, { status: 'empty' });
        return;
      }
      const now = Date.now();
      const needsSol = [...scan.trades, ...scan.cryptoTrades].some(
        (trade) => trade.usd === null && trade.sol !== null,
      );
      const solUsdAt =
        needsSol || scan.fees.length
          ? await step(() => this.prices.solHistory(since, now))
          : undefined;
      const fees = feeTotals(scan.fees, solUsdAt);
      const balances = await step(() => this.balances(row.wallet));
      const common = {
        year: row.year,
        timeZone,
        partial: scan.partial,
        now,
        ...(balances ? { balances } : {}),
      };
      const stocks = scan.trades.length
        ? computeStats(scan.trades, {
            ...common,
            kind: 'stocks',
            holdings: await step(() =>
              this.holdings(
                row.wallet,
                row.privyUserId === WRAPPED_LOOKUP_OWNER,
              ),
            ),
            ...(await step(() =>
              this.pricing('stocks', scan.trades, solUsdAt),
            )),
          })
        : undefined;
      const crypto = scan.cryptoTrades.length
        ? computeStats(scan.cryptoTrades, {
            ...common,
            kind: 'crypto',
            holdings: [],
            ...(await step(() =>
              this.pricing('crypto', scan.cryptoTrades, solUsdAt),
            )),
          })
        : undefined;
      // Oren's model phrases each view's rule-based trader type; the card works without it.
      const [stocksPersona, cryptoPersona] = await this.writePersonas(
        stocks?.stats,
        crypto?.stats,
        step,
      );
      // The repository keeps the owner's kind when the new views still have it.
      await this.cards.finish(row.id, buildId, {
        status: 'ready',
        stats: stocks
          ? { ...stocks.stats, ...stocksPersona, fees: fees.public }
          : null,
        private: stocks ? { ...stocks.private, feesUsd: fees.usd } : null,
        cryptoStats: crypto
          ? { ...crypto.stats, ...cryptoPersona, fees: fees.public }
          : null,
        cryptoPrivate: crypto ? { ...crypto.private, feesUsd: fees.usd } : null,
      });
    } catch (error) {
      this.logger.warn(`Wrapped build failed: ${message(error)}`);
      // The build already failed and is logged above; marking the row is best-effort.
      await this.cards
        .finish(row.id, buildId, { status: 'failed' })
        .catch((finishError: unknown) =>
          this.logger.warn(
            `Wrapped failure not recorded: cardId=${row.id} error=${finishError instanceof Error ? finishError.name : 'Error'}`,
          ),
        );
    }
  }

  /** Persona titles and lines for the views that exist, written in parallel; {} for any that fail. */
  private async writePersonas(
    stocks: WrappedStats | undefined,
    crypto: WrappedStats | undefined,
    step: <T>(work: () => Promise<T>) => Promise<T>,
  ): Promise<[PersonaWriting | object, PersonaWriting | object]> {
    const write = async (stats: WrappedStats | undefined) => {
      if (!stats) return {};
      try {
        return (await step(() => this.personaWriter.write(stats))) ?? {};
      } catch (error) {
        this.logger.warn(`Wrapped persona skipped: ${message(error)}`);
        return {};
      }
    };
    return Promise.all([write(stocks), write(crypto)]);
  }

  /** What the wallet holds today, by mint; undefined (PnL uncapped) when it can't be read. */
  private async balances(
    wallet: string,
  ): Promise<Map<string, number> | undefined> {
    try {
      return await this.scanner.balances(wallet);
    } catch (error) {
      this.logger.warn(
        `Wrapped balances unavailable, open positions are uncapped: ${message(error)}`,
      );
      return undefined;
    }
  }

  /** SOL history and today's prices for what's still held, for one kind's PnL. */
  private async pricing(
    kind: WrappedKind,
    trades: StockTrade[],
    solUsdAt: SolPriceAt | undefined,
  ): Promise<{ solUsdAt?: SolPriceAt; currentPrice: Map<string, number> }> {
    const held = heldAssets(trades);
    // SOL bought by selling tokens is a SOL position too, though no trade buys SOL itself.
    if (kind === 'crypto' && !held.includes(WSOL_MINT)) held.push(WSOL_MINT);
    const currentPrice = await this.prices.current(kind, held);
    return { ...(solUsdAt ? { solUsdAt } : {}), currentPrice };
  }

  private async holdings(
    wallet: string,
    chainBalancesOnly: boolean,
  ): Promise<WrappedHolding[]> {
    try {
      const portfolio = await this.portfolio.getPortfolio(
        wallet,
        chainBalancesOnly ? { chainBalancesOnly: true } : undefined,
      );
      return topHoldings(portfolio.positions);
    } catch (error) {
      this.logger.warn(`Wrapped holdings unavailable: ${message(error)}`);
      return [];
    }
  }
}

/**
 * The year's network fees: SOL and counts for the card, and dollars (each fee at SOL's
 * price that day) for the owner. Dollars are null when no fee could be priced.
 */
export function feeTotals(
  fees: FeePaid[],
  solUsdAt: SolPriceAt | undefined,
): { public: WrappedFees; usd: number | null } {
  let lamports = 0n;
  let usd = 0;
  let priced = 0;
  for (const fee of fees) {
    lamports += fee.lamports;
    const price = solUsdAt?.(fee.at);
    if (price != null) {
      usd += (Number(fee.lamports) / 1e9) * price;
      priced += 1;
    }
  }
  return {
    public: {
      sol: Math.round(Number(lamports) / 1e5) / 1e4,
      transactions: fees.length,
      failed: fees.filter((fee) => fee.failed).length,
    },
    usd: priced ? Math.round(usd * 100) / 100 : null,
  };
}

/** Name and picture from a linked X account; the card works without one. */
function identityFrom(x?: {
  name?: string;
  username?: string;
  pictureUrl?: string;
}): WrappedIdentity {
  return {
    name: x?.name ?? x?.username ?? null,
    username: x?.username ?? null,
    avatarUrl: largeAvatar(x?.pictureUrl) ?? null,
  };
}

/** `work`, or an error once the build's deadline passes. */
function beforeDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Wrapped build ran out of time')),
      Math.max(0, deadline - Date.now()),
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** X profile pictures at 400 × 400 instead of the 48 px default; only X's own image host. */
export function largeAvatar(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'pbs.twimg.com')
      return undefined;
    parsed.pathname = parsed.pathname.replace(/_normal(\.\w+)$/, '_400x400$1');
    return parsed.href;
  } catch {
    // A malformed avatar URL renders the default avatar.
    return undefined;
  }
}

/** This year in the owner's time zone. */
function currentYear(timeZone = 'UTC', now = Date.now()): number {
  return localYear(now, timeZone);
}

function isStale(row: WrappedRow, now = Date.now()): boolean {
  return (
    row.status === 'building' && now - row.updatedAt.getTime() > BUILD_STALE_MS
  );
}

/** A pasted-address card may be rebuilt. An owner's card may not. */
export function canRestartLookup(row: WrappedRow, now = Date.now()): boolean {
  if (row.privyUserId !== WRAPPED_LOOKUP_OWNER) return false;
  if (
    row.status === 'failed' &&
    now - row.updatedAt.getTime() < LOOKUP_FAIL_COOLDOWN_MS
  )
    return false;
  return canStart(row, WRAPPED_LOOKUP_OWNER, now);
}

/**
 * Share link for a lookup card that carries nothing but public stats. An owner's
 * card id stays hidden: that link can include their X name and any amounts they shared.
 */
export function lookupShareId(row: WrappedRow): string | undefined {
  if (row.status !== 'ready' || row.privyUserId !== WRAPPED_LOOKUP_OWNER)
    return undefined;
  if (row.shareAmounts || row.name || row.username || row.avatarUrl)
    return undefined;
  return row.id;
}

/** Whether a POST may (re)start a build on this card. */
export function canStart(
  row: WrappedRow,
  userId: string,
  now = Date.now(),
): boolean {
  if (row.status === 'building') return isStale(row, now);
  if (row.status === 'failed' || row.privyUserId !== userId) return true;
  return now - row.updatedAt.getTime() >= REBUILD_AFTER_MS;
}

export function toStatus(
  row: WrappedRow | undefined,
  now = Date.now(),
): WrappedStatusResponse {
  if (!row) return { status: 'none' };
  switch (row.status) {
    case 'building':
      return isStale(row, now)
        ? { status: 'failed' }
        : { status: 'building', scanned: row.scanned, total: row.total };
    case 'ready': {
      const view = chosenView(row);
      return view
        ? {
            status: 'ready',
            wrapped: toWrapped(row),
            private: view.private,
            shareAmounts: row.shareAmounts,
            choices: choices(row),
          }
        : { status: 'failed' };
    }
    case 'empty':
      return { status: 'empty', year: row.year };
    default:
      return { status: 'failed' };
  }
}

type View = { stats: WrappedStats; private: WrappedPrivateStats };

/** Each kind's stats and amounts, null when the wallet had no trades of that kind. */
export function views(row: WrappedRow): Record<WrappedKind, View | null> {
  return {
    stocks:
      row.stats && row.private
        ? { stats: row.stats, private: row.private }
        : null,
    crypto:
      row.cryptoStats && row.cryptoPrivate
        ? { stats: row.cryptoStats, private: row.cryptoPrivate }
        : null,
  };
}

/** The view the owner chose, or the other one if the chosen kind has none. */
export function chosenView(row: WrappedRow): View | null {
  const all = views(row);
  return all[row.kind] ?? all[row.kind === 'crypto' ? 'stocks' : 'crypto'];
}

export function choices(row: WrappedRow): WrappedChoices {
  const all = views(row);
  const count = (view: View | null) =>
    view ? { trades: view.stats.trades, assets: view.stats.stocks } : null;
  return { stocks: count(all.stocks), crypto: count(all.crypto) };
}

/** The public card. Never carries the Oren account id or the full wallet. */
export function toWrapped(row: WrappedRow): Wrapped {
  const view = chosenView(row)!;
  return {
    id: row.id,
    number: row.serial,
    walletShort: `${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}`,
    ...(row.name ? { name: row.name } : {}),
    ...(row.username ? { username: row.username } : {}),
    ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
    stats: view.stats,
    ...(row.shareAmounts ? { amounts: publicAmounts(view.private) } : {}),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Shared amounts for the public card: whole dollars and calendar days only. Exact cents
 * and trade times, with a ticker and the short wallet, could find the wallet on chain.
 */
export function publicAmounts(
  amounts: WrappedPrivateStats,
): WrappedPrivateStats {
  const dollars = (value: number) => Math.round(value);
  const day = (iso: string) => `${iso.slice(0, 10)}T12:00:00.000Z`;
  return {
    ...amounts,
    volumeUsd: amounts.volumeUsd === null ? null : dollars(amounts.volumeUsd),
    biggestTradeUsd:
      amounts.biggestTradeUsd === null
        ? null
        : dollars(amounts.biggestTradeUsd),
    ...(amounts.plays
      ? {
          plays: amounts.plays.map((play): WrappedPlay => ({
            ...play,
            boughtAt: day(play.boughtAt),
            ...(play.soldAt ? { soldAt: day(play.soldAt) } : {}),
            costUsd: dollars(play.costUsd),
            pnlUsd: dollars(play.pnlUsd),
          })),
        }
      : {}),
  };
}

/**
 * Counts to "top X%": 1 is the very top. Null below the minimum sample.
 * Owner cards are inside `total`. A lookup is not, so `above` can equal
 * `total`; counting the subject in the population keeps the result at most 100.
 */
export function toRanks(
  counts: { above: number; total: number; topAbove: number; topFans: number },
  hasTop: boolean,
  external = false,
): WrappedRanks {
  const topPct = (above: number, total: number) => {
    const population = external ? total + 1 : total;
    return Math.max(
      1,
      Math.min(100, Math.ceil((100 * (above + 1)) / population)),
    );
  };
  return {
    tradesTopPct:
      counts.total >= MIN_RANKED_CARDS
        ? topPct(counts.above, counts.total)
        : null,
    topAssetTopPct:
      hasTop && counts.topFans >= MIN_ASSET_FANS
        ? topPct(counts.topAbove, counts.topFans)
        : null,
    topAssetFans: hasTop ? counts.topFans : 0,
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
