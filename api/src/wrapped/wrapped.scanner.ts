import { Injectable, Logger } from '@nestjs/common';
import type { Equity } from '../../types/equity';
import type { WrappedStock } from '../../types/wrapped';
import { AlchemyService } from '../alchemy/alchemy.service';
import type { AlchemyParsedTransaction } from '../alchemy/alchemy.types';
import { USD_ASSET_ID } from '../config/constants';
import { JupiterGateway } from '../execution/jupiter/jupiter-gateway';
import { TokensService } from '../tokens/tokens.service';
import type { StockTrade } from './wrapped.stats';
import {
  DAS_BATCH,
  JUPITER_TOKEN_BATCH,
  type JupiterToken,
  SOL_TOKEN,
  tokenFromAsset,
  tokenFromJupiter,
} from './wrapped.tokens';

/** Jupiter's token list, searched by mint. */
const JUPITER_TOKEN_SEARCH = 'https://api.jup.ag/tokens/v2/search';
import {
  candidateMints,
  classifyCryptoTrades,
  classifyTrades,
  feePaid,
  walletDeltas,
  WSOL_MINT,
  type ClassifiedTrade,
  type WalletDeltas,
} from './wrapped.trades';

/** Signatures per history page, the RPC maximum. */
export const SIGNATURE_PAGE = 1000;
/** Transactions read per Wrapped; a busier wallet gets a partial card. */
export const SCAN_CAP = 3000;
export const FETCH_CONCURRENCY = 8;
export const RESOLVE_CONCURRENCY = 4;
/** Without the catalog, at most this many mints are looked up one by one. */
export const RESOLVE_FALLBACK_CAP = 200;
/** More failed reads than this share and the card would be misleading. */
export const MAX_FAILED_SHARE = 0.1;
export const PROGRESS_EVERY = 100;
/** A scan stops before a stalled build would be taken over by another request. */
export const SCAN_DEADLINE_MS = 4 * 60_000;

export class WrappedScanError extends Error {}

export interface ScanResult {
  /** Tokenized-stock trades. */
  trades: StockTrade[];
  /** Crypto token trades (SOL and other tokens); empty when their names couldn't be read. */
  cryptoTrades: StockTrade[];
  /** True when the history went past the cap, so counts are a floor. */
  partial: boolean;
  scanned: number;
  /** Network fees the wallet paid, one entry per transaction, failed ones included. */
  fees: FeePaid[];
}

export interface FeePaid {
  at: number;
  lamports: bigint;
  failed: boolean;
}

export interface ScanOptions {
  since: Date;
  onProgress?: (scanned: number, total: number) => Promise<void> | void;
  /** Absolute time (ms) the whole build must finish by; defaults to the scan's own limit. */
  deadline?: number;
  /** For tests. */
  now?: () => number;
  retryDelayMs?: number;
}

/**
 * Reads a wallet's on-chain history since a date and finds its tokenized-stock and crypto
 * trades in one pass. Read-only: it never signs or sends anything.
 */
@Injectable()
export class WrappedScanner {
  private readonly logger = new Logger(WrappedScanner.name);

  constructor(
    private readonly alchemy: AlchemyService,
    private readonly tokens: TokensService,
    private readonly jupiter: JupiterGateway,
  ) {}

  async scan(wallet: string, options: ScanOptions): Promise<ScanResult> {
    const now = options.now ?? Date.now;
    const deadline = options.deadline ?? now() + SCAN_DEADLINE_MS;
    const { signatures, partial } = await this.signatures(
      wallet,
      options.since,
    );
    await options.onProgress?.(0, signatures.length);

    let failed = 0;
    let lastError: unknown;
    let scanned = 0;
    const fees: FeePaid[] = [];
    const read = await pool(
      signatures,
      FETCH_CONCURRENCY,
      async ({ signature, at, order }) => {
        if (now() > deadline)
          throw new WrappedScanError('Wrapped scan ran out of time');
        const tx = await this.fetch(
          signature,
          options.retryDelayMs ?? 500,
          (error) => (lastError = error),
        );
        scanned += 1;
        if (scanned % PROGRESS_EVERY === 0)
          await options.onProgress?.(scanned, signatures.length);
        if (!tx) {
          failed += 1;
          return null;
        }
        const fee = feePaid(tx, wallet);
        if (fee !== null)
          fees.push({ at, lamports: fee, failed: !!tx.meta?.err });
        if (tx.meta?.err) return null;
        return { signature, at, order, deltas: walletDeltas(tx, wallet) };
      },
    );
    if (failed)
      this.logger.warn(
        `Wrapped could not read ${failed} of ${signatures.length} transactions: ${describe(lastError)}`,
      );
    if (failed > signatures.length * MAX_FAILED_SHARE)
      throw new WrappedScanError(
        `Wrapped scan could not read ${failed} of ${signatures.length} transactions`,
      );

    const swaps = read.filter(
      (
        item,
      ): item is {
        signature: string;
        at: number;
        order: number;
        deltas: WalletDeltas;
      } => item !== null,
    );
    // The steps after reading also count as progress, so a slow lookup doesn't look dead.
    await options.onProgress?.(signatures.length, signatures.length);
    const stocks = await this.resolve(
      new Set(swaps.flatMap((item) => candidateMints(item.deltas))),
    );
    await options.onProgress?.(signatures.length, signatures.length);
    const isStock = (mint: string) => stocks.has(mint);
    const trades = swaps.flatMap(({ signature, at, order, deltas }) =>
      classifyTrades(signature, at, deltas, isStock).map((trade) => ({
        ...trade,
        order,
        stock: stocks.get(trade.mint)!,
      })),
    );
    const crypto = swaps.flatMap(({ signature, at, order, deltas }) =>
      classifyCryptoTrades(signature, at, deltas, isStock).map((trade) => ({
        ...trade,
        order,
      })),
    );
    const cryptoTrades = await this.nameCrypto(crypto);
    return { trades, cryptoTrades, partial, scanned: signatures.length, fees };
  }

  /**
   * Names each crypto trade's token through Jupiter's token list, or DAS when Jupiter
   * can't answer. Unnamed tokens (likely spam) are left out. If neither can answer, the
   * scan fails: a card missing its crypto trades would replace a good one, and a failed
   * build keeps the last stats.
   */
  private async nameCrypto(trades: ClassifiedTrade[]): Promise<StockTrade[]> {
    const mints = [...new Set(trades.map((trade) => trade.mint))].filter(
      (mint) => mint !== WSOL_MINT,
    );
    const tokens = new Map<string, WrappedStock>([[WSOL_MINT, SOL_TOKEN]]);
    if (mints.length) {
      let named: Map<string, WrappedStock>;
      try {
        named = await this.nameFromJupiter(mints);
      } catch (jupiterError) {
        this.logger.warn(
          `Jupiter token list unavailable, trying DAS: ${describe(jupiterError)}`,
        );
        try {
          named = await this.nameFromDas(mints);
        } catch (error) {
          throw new WrappedScanError(
            `Wrapped could not name ${mints.length} crypto tokens: ${describe(jupiterError)}; ${describe(error)}`,
          );
        }
      }
      for (const [mint, token] of named) tokens.set(mint, token);
    }
    return trades.flatMap((trade) => {
      const stock = tokens.get(trade.mint);
      return stock ? [{ ...trade, stock }] : [];
    });
  }

  private async nameFromJupiter(
    mints: string[],
  ): Promise<Map<string, WrappedStock>> {
    const named = new Map<string, WrappedStock>();
    for (let start = 0; start < mints.length; start += JUPITER_TOKEN_BATCH) {
      const batch = mints.slice(start, start + JUPITER_TOKEN_BATCH);
      const url = new URL(JUPITER_TOKEN_SEARCH);
      url.searchParams.set('query', batch.join(','));
      const response = await this.jupiter.fetch(
        url.href,
        { method: 'GET', headers: { accept: 'application/json' } },
        'Jupiter token search',
        'background',
      );
      if (!response.ok) {
        // Releasing the socket is cleanup; the HTTP error below is what matters.
        await response.body?.cancel().catch(() => undefined);
        throw new Error(`Jupiter token search HTTP ${response.status}`);
      }
      const entries = (await response.json()) as unknown;
      if (!Array.isArray(entries))
        throw new Error('Jupiter token search returned no list');
      // Search can also match on text, so only exact mint hits count.
      const byMint = new Map<string, JupiterToken>();
      for (const entry of entries as JupiterToken[])
        if (entry && typeof entry.id === 'string') byMint.set(entry.id, entry);
      for (const mint of batch) {
        const token = tokenFromJupiter(mint, byMint.get(mint));
        if (token) named.set(mint, token);
      }
    }
    return named;
  }

  private async nameFromDas(
    mints: string[],
  ): Promise<Map<string, WrappedStock>> {
    const named = new Map<string, WrappedStock>();
    for (let start = 0; start < mints.length; start += DAS_BATCH) {
      const batch = mints.slice(start, start + DAS_BATCH);
      const assets = await this.alchemy.getAssetBatch(batch);
      // Results come back in request order; match by id when DAS includes it.
      const byId = new Map(
        assets.flatMap((asset) => (asset?.id ? [[asset.id, asset]] : [])),
      );
      batch.forEach((mint, index) => {
        const positional = assets[index];
        const token = tokenFromAsset(
          mint,
          byId.get(mint) ??
            (positional && !positional.id ? positional : undefined),
        );
        if (token) named.set(mint, token);
      });
    }
    return named;
  }

  /** Successful signatures since `since`, newest first, up to the cap. */
  private async signatures(wallet: string, since: Date) {
    const found: { signature: string; at: number }[] = [];
    // History comes newest first, so each transaction's place, oldest first, is counted
    // back from the end once the list is complete.
    const ordered = () =>
      found.map((item, index) => ({ ...item, order: found.length - index }));
    let before: string | undefined;
    for (;;) {
      const page = await this.alchemy.getTransactionHistory(wallet, {
        limit: SIGNATURE_PAGE,
        before,
      });
      for (const item of page) {
        if (!item.blockTime) continue;
        if (item.blockTime < since)
          return { signatures: ordered(), partial: false };
        // Failed transactions still cost a fee, so they're read too (and never count as trades).
        if (!item.signature) continue;
        if (found.length >= SCAN_CAP)
          return { signatures: ordered(), partial: true };
        found.push({ signature: item.signature, at: item.blockTime.getTime() });
      }
      if (page.length < SIGNATURE_PAGE)
        return { signatures: ordered(), partial: false };
      before = page[page.length - 1].signature;
    }
  }

  /** The parsed transaction, null when the RPC has none, undefined when reading failed twice. */
  private async fetch(
    signature: string,
    retryDelayMs: number,
    onError: (error: unknown) => void,
  ): Promise<AlchemyParsedTransaction | undefined> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        // The signature came from this wallet's history, so the transaction exists: a null
        // answer means the node couldn't serve it, not that there's nothing to read.
        const tx = await this.alchemy.getParsedTransaction(signature);
        if (tx) return tx;
        if (attempt === 1)
          onError(new Error(`No transaction returned for ${signature}`));
      } catch (error) {
        if (attempt === 1) onError(error);
      }
      if (attempt === 0)
        await new Promise((done) => setTimeout(done, retryDelayMs));
    }
    return undefined;
  }

  /**
   * Units the wallet holds today, by mint; SOL (native plus wrapped) under the wrapped SOL
   * mint. Strict: if either token program can't be read, this throws, so open positions
   * stay uncapped instead of reading as sold (tokenized stocks are Token-2022).
   */
  async balances(wallet: string): Promise<Map<string, number>> {
    const [tokens, sol] = await Promise.all([
      this.alchemy.getTokenAccounts(wallet, { strict: true }),
      this.alchemy.getSolBalance(wallet),
    ]);
    const held = new Map<string, number>();
    for (const token of tokens)
      held.set(token.mint, (held.get(token.mint) ?? 0) + (token.uiAmount ?? 0));
    held.set(WSOL_MINT, (held.get(WSOL_MINT) ?? 0) + sol);
    return held;
  }

  /**
   * Each mint once; only tokenized stocks come back. Cash-like assets are not stocks.
   * The stock catalog answers first, in one call, so a wallet full of memecoins doesn't
   * cost one lookup per token. Only if the catalog can't be read does it fall back to
   * looking mints up one by one (at most RESOLVE_FALLBACK_CAP). If any of those fail, or
   * there are more mints than the cap, the scan fails rather than quietly dropping stock
   * trades from the card.
   */
  private async resolve(
    mints: Set<string>,
  ): Promise<Map<string, WrappedStock>> {
    const stocks = new Map<string, WrappedStock>();
    const add = (mint: string, equity: Equity | null) => {
      if (!equity || equity.id === USD_ASSET_ID) return;
      stocks.set(mint, {
        assetId: equity.id,
        ticker: equity.ticker,
        name: equity.name,
        ...(equity.logo ? { logo: equity.logo } : {}),
      });
    };
    if (!mints.size) return stocks;
    try {
      const byMint = new Map<string, Equity>();
      for (const equity of await this.tokens.getStocks())
        for (const variant of equity.variants ?? [])
          byMint.set(variant.mint, equity);
      // A catalog without any mints can't answer; look them up instead.
      if (!byMint.size) throw new Error('the stock catalog lists no mints');
      for (const mint of mints) add(mint, byMint.get(mint) ?? null);
      return stocks;
    } catch (error) {
      this.logger.warn(`Stock catalog unavailable: ${describe(error)}`);
    }
    const list = [...mints].slice(0, RESOLVE_FALLBACK_CAP);
    let failed = 0;
    const resolved = await pool(list, RESOLVE_CONCURRENCY, async (mint) => {
      try {
        return await this.tokens.resolveMint(mint);
      } catch {
        // Counted, then reported together as one WrappedScanError below.
        failed += 1;
        return null;
      }
    });
    if (failed || mints.size > list.length)
      throw new WrappedScanError(
        `Wrapped could not look up ${failed + mints.size - list.length} of ${mints.size} tokens without the stock catalog`,
      );
    resolved.forEach((equity, index) => add(list[index], equity));
    return stocks;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function pool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const current = next++;
      results[current] = await fn(items[current]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker),
  );
  return results;
}
