import { Logger } from '@nestjs/common';
import type { AlchemyService } from '../alchemy/alchemy.service';
import type {
  AlchemyDasAsset,
  AlchemyParsedTransaction,
} from '../alchemy/alchemy.types';
import type { JupiterGateway } from '../execution/jupiter/jupiter-gateway';
import type { TokensService } from '../tokens/tokens.service';
import type { JupiterToken } from './wrapped.tokens';
import {
  AAPLX,
  balance,
  failedSwap,
  parsedTx,
  RENT,
  solBuy,
  stockSwap,
  transferIn,
  TSLAX,
  usdcBuy,
  USDC_MINT,
  usdcSell,
  WALLET,
  WSOL_MINT,
} from '../test/wrapped.fixtures';
import {
  SCAN_CAP,
  SIGNATURE_PAGE,
  WrappedScanError,
  WrappedScanner,
} from './wrapped.scanner';

const YEAR_START = new Date('2026-01-01T00:00:00Z');
const IN_YEAR = Date.parse('2026-06-01T00:00:00Z');

interface Sig {
  signature: string;
  blockTime?: Date;
  err?: unknown;
}

function sigs(count: number, from = 0, at = IN_YEAR): Sig[] {
  return Array.from({ length: count }, (_, index) => ({
    signature: `s${from + index}`,
    blockTime: new Date(at - (from + index) * 60_000),
  }));
}

function setup(options: {
  history: Sig[];
  txs?: Record<string, AlchemyParsedTransaction | null | Error>;
  fallback?: AlchemyParsedTransaction | null;
  equities?: Record<string, { id: string; ticker: string; name: string }>;
  resolveError?: boolean;
  assets?: Record<string, AlchemyDasAsset>;
  dasError?: boolean;
  /** Jupiter's token list; without it, Jupiter is down and DAS answers. */
  jupiterTokens?: Record<string, JupiterToken>;
}) {
  const alchemy = {
    getTransactionHistory: jest.fn(
      (
        _wallet: string,
        { limit, before }: { limit: number; before?: string },
      ) => {
        const start = before
          ? options.history.findIndex((item) => item.signature === before) + 1
          : 0;
        return Promise.resolve(options.history.slice(start, start + limit));
      },
    ),
    getAssetBatch: jest.fn((ids: string[]) =>
      options.dasError
        ? Promise.reject(new Error('das down'))
        : Promise.resolve(ids.map((id) => options.assets?.[id] ?? null)),
    ),
    getParsedTransaction: jest.fn((signature: string) => {
      const tx = options.txs?.[signature];
      if (tx instanceof Error) return Promise.reject(tx);
      return Promise.resolve(
        tx === undefined ? (options.fallback ?? EMPTY_TX) : tx,
      );
    }),
  };
  const equities = options.equities ?? {
    [AAPLX]: { id: 'aapl', ticker: 'AAPL', name: 'Apple' },
    [TSLAX]: { id: 'tsla', ticker: 'TSLA', name: 'Tesla' },
  };
  const tokens = {
    resolveMint: jest.fn((mint: string) =>
      options.resolveError
        ? Promise.reject(new Error('tokens down'))
        : Promise.resolve(equities[mint] ?? null),
    ),
  };
  const jupiter = {
    fetch: jest.fn((url: string) => {
      if (!options.jupiterTokens)
        return Promise.resolve(new Response('down', { status: 503 }));
      const mints = new URL(url).searchParams.get('query')?.split(',') ?? [];
      const found = mints.flatMap((mint) => {
        const entry = options.jupiterTokens?.[mint];
        return entry ? [entry] : [];
      });
      return Promise.resolve(Response.json(found));
    }),
  };
  const scanner = new WrappedScanner(
    alchemy as unknown as AlchemyService,
    tokens as unknown as TokensService,
    jupiter as unknown as JupiterGateway,
  );
  return { scanner, alchemy, tokens, jupiter };
}

/** A readable transaction that moved nothing for the wallet. */
const EMPTY_TX = parsedTx({});

const scan = (scanner: WrappedScanner, onProgress?: jest.Mock) =>
  scanner.scan(WALLET, { since: YEAR_START, onProgress, retryDelayMs: 0 });

describe('WrappedScanner', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterAll(() => jest.restoreAllMocks());

  it('finds the year’s stock trades and resolves each mint once', async () => {
    const { scanner, tokens } = setup({
      history: [
        ...sigs(6),
        { signature: 'last-year', blockTime: new Date('2025-12-31T23:59:00Z') },
      ],
      txs: {
        s0: usdcBuy,
        s1: usdcSell,
        s2: solBuy,
        s3: stockSwap,
        s4: transferIn,
        s5: failedSwap,
        'last-year': usdcBuy,
      },
    });
    const result = await scan(scanner);
    expect(
      result.trades.map(({ signature, side, stock, usd }) => [
        signature,
        side,
        stock.ticker,
        usd,
      ]),
    ).toEqual([
      ['s0', 'buy', 'AAPL', 50],
      ['s1', 'sell', 'AAPL', 30.5],
      ['s2', 'buy', 'TSLA', null],
      ['s3', 'sell', 'AAPL', null],
      ['s3', 'buy', 'TSLA', null],
    ]);
    expect(result).toMatchObject({ partial: false, scanned: 6 });
    expect(tokens.resolveMint).toHaveBeenCalledTimes(2);
    expect(result.trades[0].at).toBe(IN_YEAR);
  });

  it('numbers trades by their place in history, oldest first, for same-second ties', async () => {
    const at = new Date(IN_YEAR);
    // Newest first, as the node returns it; both in the same second.
    const { scanner } = setup({
      history: [
        { signature: 'a-sell', blockTime: at },
        { signature: 'z-buy', blockTime: at },
      ],
      txs: { 'a-sell': usdcSell, 'z-buy': usdcBuy },
    });
    const result = await scan(scanner);
    const order = Object.fromEntries(
      result.trades.map((trade) => [trade.signature, trade.order]),
    );
    expect(order['z-buy']).toBe(1);
    expect(order['a-sell']).toBe(2);
  });

  it('reads failed transactions for their fee but never counts them as trades', async () => {
    const failed = {
      meta: { err: { x: 1 }, fee: 105_000, preBalances: [], postBalances: [] },
      transaction: { message: { accountKeys: [{ pubkey: WALLET }] } },
    };
    const { scanner, alchemy } = setup({
      history: [
        { signature: 'bad', blockTime: new Date(IN_YEAR), err: { x: 1 } },
        { signature: 'no-time' },
        ...sigs(1),
      ],
      txs: { s0: usdcBuy, bad: failed as never },
    });
    const result = await scan(scanner);
    expect(alchemy.getParsedTransaction.mock.calls.flat().sort()).toEqual([
      'bad',
      's0',
    ]);
    expect(result.trades).toHaveLength(1);
    expect(result.fees).toContainEqual({
      at: IN_YEAR,
      lamports: 105_000n,
      failed: true,
    });
  });

  it('pages history with the before cursor until it passes the year start', async () => {
    const history = [
      ...sigs(SIGNATURE_PAGE + 10),
      { signature: 'old', blockTime: new Date('2025-06-01T00:00:00Z') },
      ...sigs(5, 5000, Date.parse('2025-06-01T00:00:00Z')),
    ];
    const { scanner, alchemy } = setup({ history });
    const result = await scan(scanner);
    expect(alchemy.getTransactionHistory.mock.calls).toEqual([
      [WALLET, { limit: SIGNATURE_PAGE, before: undefined }],
      [WALLET, { limit: SIGNATURE_PAGE, before: `s${SIGNATURE_PAGE - 1}` }],
    ]);
    expect(result).toMatchObject({
      scanned: SIGNATURE_PAGE + 10,
      partial: false,
    });
  });

  it('stops at the cap and marks the card partial', async () => {
    const { scanner, alchemy } = setup({ history: sigs(SCAN_CAP + 1) });
    const result = await scan(scanner);
    expect(result).toMatchObject({ scanned: SCAN_CAP, partial: true });
    expect(alchemy.getParsedTransaction).toHaveBeenCalledTimes(SCAN_CAP);
  });

  it('is not partial when the history ends exactly at the cap', async () => {
    const { scanner } = setup({ history: sigs(SCAN_CAP) });
    expect(await scan(scanner)).toMatchObject({
      scanned: SCAN_CAP,
      partial: false,
    });
  });

  it('reports progress every hundred transactions', async () => {
    const onProgress = jest.fn();
    const { scanner } = setup({ history: sigs(250) });
    await scan(scanner, onProgress);
    expect(onProgress.mock.calls).toEqual([
      [0, 250],
      [100, 250],
      [200, 250],
      // The lookups after reading count as progress too.
      [250, 250],
      [250, 250],
    ]);
  });

  it('retries a failed read once', async () => {
    const { scanner, alchemy } = setup({ history: sigs(1) });
    alchemy.getParsedTransaction
      .mockRejectedValueOnce(new Error('429'))
      .mockResolvedValueOnce(usdcBuy);
    expect((await scan(scanner)).trades).toHaveLength(1);
    expect(alchemy.getParsedTransaction).toHaveBeenCalledTimes(2);
  });

  it('retries a transaction the node returned as null', async () => {
    const { scanner, alchemy } = setup({ history: sigs(1) });
    alchemy.getParsedTransaction
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(usdcBuy);
    expect((await scan(scanner)).trades).toHaveLength(1);
    expect(alchemy.getParsedTransaction).toHaveBeenCalledTimes(2);
  });

  it('fails instead of reporting an empty year when no transaction comes back', async () => {
    const { scanner, alchemy } = setup({ history: sigs(5) });
    alchemy.getParsedTransaction.mockResolvedValue(null);
    await expect(scan(scanner)).rejects.toThrow(WrappedScanError);
  });

  it('tolerates a few unreadable transactions', async () => {
    const txs: Record<string, Error> = {};
    for (let i = 0; i < 10; i += 1) txs[`s${i}`] = new Error('timeout');
    const { scanner } = setup({ history: sigs(100), txs, fallback: usdcBuy });
    expect((await scan(scanner)).trades).toHaveLength(90);
  });

  it('fails when more than one in ten transactions cannot be read', async () => {
    const txs: Record<string, Error> = {};
    for (let i = 0; i < 11; i += 1) txs[`s${i}`] = new Error('timeout');
    const { scanner } = setup({ history: sigs(100), txs, fallback: usdcBuy });
    await expect(scan(scanner)).rejects.toThrow(WrappedScanError);
  });

  it('fails the scan when tokens cannot be looked up without the catalog', async () => {
    const { scanner } = setup({
      history: sigs(1),
      txs: { s0: usdcBuy },
      resolveError: true,
    });
    await expect(scan(scanner)).rejects.toBeInstanceOf(WrappedScanError);
  });

  it('reads balances strictly so a Token-2022 failure is an error, not zero', async () => {
    const { scanner, alchemy } = setup({ history: [] });
    Object.assign(alchemy, {
      getTokenAccounts: jest
        .fn()
        .mockResolvedValue([{ mint: AAPLX, uiAmount: 2 }]),
      getSolBalance: jest.fn().mockResolvedValue(1.5),
    });
    const held = await scanner.balances(WALLET);
    expect(
      (alchemy as unknown as { getTokenAccounts: jest.Mock }).getTokenAccounts,
    ).toHaveBeenCalledWith(WALLET, { strict: true });
    expect(held.get(AAPLX)).toBe(2);
    expect(held.get(WSOL_MINT)).toBe(1.5);

    Object.assign(alchemy, {
      getTokenAccounts: jest
        .fn()
        .mockRejectedValue(new Error('Incomplete token accounts')),
    });
    await expect(scanner.balances(WALLET)).rejects.toThrow(
      'Incomplete token accounts',
    );
  });

  it('answers from the stock catalog in one call when it can', async () => {
    const { scanner, tokens } = setup({
      history: sigs(1),
      txs: { s0: usdcBuy },
    });
    Object.assign(tokens, {
      getStocks: jest.fn().mockResolvedValue([
        {
          id: 'aapl',
          ticker: 'AAPL',
          name: 'Apple',
          variants: [{ mint: AAPLX }],
        },
      ]),
    });
    const result = await scan(scanner);
    expect(result.trades.map((trade) => trade.stock.assetId)).toEqual(['aapl']);
    expect(tokens.resolveMint).not.toHaveBeenCalled();
  });

  it('does not count stablecoins the registry knows as cash', async () => {
    const { scanner } = setup({
      history: sigs(1),
      txs: { s0: usdcBuy },
      equities: { [AAPLX]: { id: 'usd', ticker: 'USD', name: 'US Dollar' } },
    });
    expect((await scan(scanner)).trades).toEqual([]);
  });

  it('stops a scan that runs past its deadline', async () => {
    let clock = 0;
    const { scanner } = setup({ history: sigs(5), fallback: usdcBuy });
    await expect(
      scanner.scan(WALLET, {
        since: YEAR_START,
        retryDelayMs: 0,
        now: () => (clock += 60_000),
      }),
    ).rejects.toThrow('ran out of time');
  });

  it('returns nothing for a wallet with no history this year', async () => {
    const { scanner, tokens } = setup({ history: [] });
    expect(await scan(scanner)).toEqual({
      trades: [],
      cryptoTrades: [],
      partial: false,
      scanned: 0,
      fees: [],
    });
    expect(tokens.resolveMint).not.toHaveBeenCalled();
  });
  describe('crypto', () => {
    const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
    const SPAM = 'Spam1111111111111111111111111111111111111111';
    const bonkBuy = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '100')],
      post: [
        balance(5, WALLET, USDC_MINT, '80'),
        balance(6, WALLET, BONK, '5000'),
      ],
      solChange: -RENT,
    });
    const spamBuy = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '80')],
      post: [
        balance(5, WALLET, USDC_MINT, '79'),
        balance(6, WALLET, SPAM, '1'),
      ],
    });
    const solSale = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '0')],
      post: [balance(5, WALLET, USDC_MINT, '150')],
      solChange: -1_000_000_000,
    });
    const assets: Record<string, AlchemyDasAsset> = {
      [BONK]: {
        id: BONK,
        content: {
          metadata: { name: 'Bonk', symbol: 'Bonk' },
          links: { image: 'https://arweave.net/bonk.png' },
        },
        token_info: { symbol: 'BONK' },
      },
      [SPAM]: { id: SPAM, content: { metadata: {} } },
    };

    it('falls back to DAS to name crypto trades when Jupiter is down', async () => {
      const { scanner, alchemy } = setup({
        history: sigs(4),
        txs: { s0: bonkBuy, s1: spamBuy, s2: solSale, s3: usdcBuy },
        assets,
      });
      const result = await scan(scanner);
      expect(result.trades.map((trade) => trade.stock.ticker)).toEqual([
        'AAPL',
      ]);
      expect(
        result.cryptoTrades.map(({ signature, side, stock, usd }) => [
          signature,
          side,
          stock,
          usd,
        ]),
      ).toEqual([
        [
          's0',
          'buy',
          {
            assetId: BONK,
            ticker: 'BONK',
            name: 'Bonk',
            logo: 'https://arweave.net/bonk.png',
          },
          20,
        ],
        [
          's2',
          'sell',
          { assetId: WSOL_MINT, ticker: 'SOL', name: 'Solana' },
          150,
        ],
      ]);
      // One batch for every token mint but SOL; the unnamed one is left out as spam.
      expect(alchemy.getAssetBatch).toHaveBeenCalledTimes(1);
      expect(alchemy.getAssetBatch.mock.calls[0][0].sort()).toEqual(
        [BONK, SPAM].sort(),
      );
    });

    it('fails the scan when Jupiter and DAS are both down, so the last card is kept', async () => {
      const { scanner } = setup({
        history: sigs(2),
        txs: { s0: bonkBuy, s1: usdcBuy },
        dasError: true,
      });
      await expect(scan(scanner)).rejects.toBeInstanceOf(WrappedScanError);
    });

    it('names crypto trades through Jupiter without calling DAS', async () => {
      const { scanner, alchemy, jupiter } = setup({
        history: sigs(3),
        txs: { s0: bonkBuy, s1: spamBuy, s2: usdcBuy },
        jupiterTokens: {
          [BONK]: {
            id: BONK,
            name: 'Bonk',
            symbol: 'Bonk',
            icon: 'https://static.jup.ag/bonk.webp',
          },
          [SPAM]: { id: SPAM },
        },
      });
      const result = await scan(scanner);
      expect(result.cryptoTrades.map((trade) => trade.stock)).toEqual([
        {
          assetId: BONK,
          ticker: 'Bonk',
          name: 'Bonk',
          logo: 'https://static.jup.ag/bonk.webp',
        },
      ]);
      expect(jupiter.fetch).toHaveBeenCalledTimes(1);
      expect(alchemy.getAssetBatch).not.toHaveBeenCalled();
    });

    it('does not look tokens up when there are no crypto trades', async () => {
      const { scanner, alchemy, jupiter } = setup({
        history: sigs(1),
        txs: { s0: usdcBuy },
      });
      await scan(scanner);
      expect(alchemy.getAssetBatch).not.toHaveBeenCalled();
      expect(jupiter.fetch).not.toHaveBeenCalled();
    });
  });
});
