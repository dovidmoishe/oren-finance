import {
  AAPLX,
  balance,
  basketBuy,
  closeAndSend,
  failedSwap,
  FEE,
  jupiterRoute,
  parsedTx,
  RENT,
  solBuy,
  solSell,
  stockSwap,
  transferIn,
  transferOut,
  TSLAX,
  USDC_MINT,
  USDT,
  usdcBuy,
  usdcSell,
  WALLET,
  WSOL_MINT,
  FRIEND as FRIEND_ACCOUNT,
} from '../test/wrapped.fixtures';
import type { AlchemyParsedTransaction } from '../alchemy/alchemy.types';
import {
  candidateMints,
  classifyCryptoTrades,
  classifyTrades,
  hasTwoSides,
  walletDeltas,
} from './wrapped.trades';

const STOCKS = new Set([AAPLX, TSLAX]);
const isStock = (mint: string) => STOCKS.has(mint);

function trades(tx: AlchemyParsedTransaction) {
  return classifyTrades('sig', 1_000, walletDeltas(tx, WALLET), isStock).map(
    ({ mint, side, usd, txUsd }) => ({ mint, side, usd, txUsd }),
  );
}

describe('walletDeltas', () => {
  it('nets the wallet’s token accounts and drops mints that did not change', () => {
    const deltas = walletDeltas(jupiterRoute, WALLET);
    expect([...deltas.tokens.keys()].sort()).toEqual([USDC_MINT, AAPLX].sort());
    expect(deltas.tokens.get(USDC_MINT)).toEqual({
      raw: -25_000_000n,
      decimals: 6,
    });
    expect(deltas.tokens.get(AAPLX)).toEqual({ raw: 10_000_000n, decimals: 8 });
    expect(deltas.tokens.has(USDT)).toBe(false);
  });

  it('adds the fee back for the fee payer and keeps rent', () => {
    expect(walletDeltas(usdcBuy, WALLET).solLamports).toBe(BigInt(-RENT));
    expect(walletDeltas(failedSwap, WALLET).solLamports).toBe(0n);
  });

  it('finds the wallet among string account keys and outside the fee payer slot', () => {
    expect(walletDeltas(jupiterRoute, WALLET).solLamports).toBe(BigInt(-RENT));
    const notPayer = parsedTx({ walletIndex: 2, solChange: -1_000 });
    expect(walletDeltas(notPayer, WALLET).solLamports).toBe(-1_000n);
  });

  it('leaves out rent for a token account the swap opened', () => {
    // A 0.05 SOL memecoin buy that opens the token account (index 4).
    const tx = parsedTx({
      post: [balance(4, WALLET, AAPLX, '1')],
      solChange: -50_000_000 - RENT,
    });
    tx.meta!.preBalances![4] = 0;
    tx.meta!.postBalances![4] = RENT;
    expect(walletDeltas(tx, WALLET).solLamports).toBe(-50_000_000n);
  });

  it('leaves out the refund from a token account the swap closed', () => {
    const tx = parsedTx({
      pre: [balance(4, WALLET, AAPLX, '1')],
      solChange: 50_000_000 + RENT,
    });
    tx.meta!.preBalances![4] = RENT;
    tx.meta!.postBalances![4] = 0;
    expect(walletDeltas(tx, WALLET).solLamports).toBe(50_000_000n);
  });

  it('counts only the rent part of a wrapped SOL account it opened', () => {
    const tx = parsedTx({
      post: [balance(4, WALLET, WSOL_MINT, '0.2')],
      solChange: -200_000_000 - RENT,
    });
    tx.meta!.preBalances![4] = 0;
    tx.meta!.postBalances![4] = 200_000_000 + RENT;
    expect(walletDeltas(tx, WALLET).solLamports).toBe(0n);
  });

  it('leaves out tips to a block engine', () => {
    const tip = 1_000_000;
    const tx = parsedTx({
      post: [balance(4, WALLET, AAPLX, '1')],
      solChange: -50_000_000 - tip,
    });
    tx.meta!.innerInstructions = [
      {
        index: 0,
        instructions: [
          {
            program: 'system',
            parsed: {
              type: 'transfer',
              info: {
                source: WALLET,
                destination: '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
                lamports: tip,
              },
            },
          },
        ],
      },
    ];
    expect(walletDeltas(tx, WALLET).solLamports).toBe(-50_000_000n);
  });

  it('keeps a SOL transfer to anyone else in the trade', () => {
    const tx = parsedTx({
      post: [balance(4, WALLET, AAPLX, '1')],
      solChange: -50_000_000,
    });
    tx.transaction!.message!.instructions = [
      {
        program: 'system',
        parsed: {
          type: 'transfer',
          info: {
            source: WALLET,
            destination: FRIEND_ACCOUNT,
            lamports: 50_000_000,
          },
        },
      },
    ];
    expect(walletDeltas(tx, WALLET).solLamports).toBe(-50_000_000n);
  });

  it('counts wrapped SOL the wallet keeps as SOL', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, WSOL_MINT, '1')],
      post: [
        balance(5, WALLET, WSOL_MINT, '0.4'),
        balance(6, WALLET, AAPLX, '0.1'),
      ],
    });
    const deltas = walletDeltas(tx, WALLET);
    expect(deltas.tokens.has(WSOL_MINT)).toBe(false);
    expect(deltas.solLamports).toBe(-600_000_000n);
    expect(trades(tx)).toEqual([
      { mint: AAPLX, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('is empty for a wallet the transaction never touched', () => {
    const deltas = walletDeltas(
      usdcBuy,
      'SomeoneElse111111111111111111111111111111111',
    );
    expect(deltas.tokens.size).toBe(0);
    expect(deltas.solLamports).toBe(0n);
  });

  it('survives missing meta and malformed amounts', () => {
    expect(walletDeltas({}, WALLET).tokens.size).toBe(0);
    const tx = parsedTx({
      post: [
        {
          mint: AAPLX,
          owner: WALLET,
          uiTokenAmount: { amount: 'oops', decimals: 8 },
        },
      ],
    });
    expect(walletDeltas(tx, WALLET).tokens.size).toBe(0);
  });
});

describe('classifyTrades', () => {
  it('reads a USDC buy with its dollar value', () => {
    expect(trades(usdcBuy)).toEqual([
      { mint: AAPLX, side: 'buy', usd: 50, txUsd: 50 },
    ]);
  });

  it('reads a USDC sell with its dollar value', () => {
    expect(trades(usdcSell)).toEqual([
      { mint: AAPLX, side: 'sell', usd: 30.5, txUsd: 30.5 },
    ]);
  });

  it('reads a buy paid in SOL, without a dollar value', () => {
    expect(trades(solBuy)).toEqual([
      { mint: TSLAX, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('reads a sell for SOL even when the closed account’s rent comes back too', () => {
    expect(trades(solSell)).toEqual([
      { mint: TSLAX, side: 'sell', usd: null, txUsd: null },
    ]);
  });

  it('counts a stock-to-stock swap as a sell and a buy', () => {
    expect(trades(stockSwap)).toEqual([
      { mint: AAPLX, side: 'sell', usd: null, txUsd: null },
      { mint: TSLAX, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('ignores transfers in and out with nothing on the other side', () => {
    expect(trades(transferIn)).toEqual([]);
    expect(trades(transferOut)).toEqual([]);
    expect(trades(closeAndSend)).toEqual([]);
  });

  it('finds nothing in a failed transaction', () => {
    expect(trades(failedSwap)).toEqual([]);
  });

  it('reads a routed Jupiter buy from the wallet’s own accounts only', () => {
    expect(trades(jupiterRoute)).toEqual([
      { mint: AAPLX, side: 'buy', usd: 25, txUsd: 25 },
    ]);
  });

  it('splits no dollars across a basket but keeps its total for volume', () => {
    expect(trades(basketBuy)).toEqual([
      { mint: AAPLX, side: 'buy', usd: null, txUsd: 100 },
      { mint: TSLAX, side: 'buy', usd: null, txUsd: 100 },
    ]);
  });

  it('prices a stock bought with any dollar stablecoin, not only USDC', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, USDT, '20')],
      post: [balance(5, WALLET, USDT, '0'), balance(6, WALLET, AAPLX, '0.1')],
    });
    expect(trades(tx)).toEqual([
      { mint: AAPLX, side: 'buy', usd: 20, txUsd: 20 },
    ]);
  });

  it('counts a stock paid for with another token, without a dollar value', () => {
    const OTHER = 'Other111111111111111111111111111111111111111';
    const tx = parsedTx({
      pre: [balance(5, WALLET, OTHER, '20')],
      post: [balance(5, WALLET, OTHER, '0'), balance(6, WALLET, AAPLX, '0.1')],
    });
    expect(trades(tx)).toEqual([
      { mint: AAPLX, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('does not take USDC moving the same way as the stock for its price', () => {
    // A stock and USDC both arrive, with SOL paid out: the USDC is not the stock's price.
    const tx = parsedTx({
      pre: [],
      post: [
        balance(5, WALLET, USDC_MINT, '3'),
        balance(6, WALLET, AAPLX, '0.1'),
      ],
      solChange: -200_000_000,
    });
    expect(trades(tx)).toEqual([
      { mint: AAPLX, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('ignores tokens that are not stocks', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '20')],
      post: [
        balance(5, WALLET, USDC_MINT, '0'),
        balance(6, WALLET, USDT, '20'),
      ],
    });
    expect(trades(tx)).toEqual([]);
  });

  it('keeps fees and tips small enough to never look like a SOL payment', () => {
    const tx = parsedTx({
      pre: [],
      post: [balance(6, WALLET, AAPLX, '0.1')],
      solChange: -RENT - 1_000_000 - FEE,
    });
    expect(trades(tx)).toEqual([]);
  });
});

describe('candidate mints', () => {
  it('asks only about tokens in two-sided transactions, never stablecoins', () => {
    expect(candidateMints(walletDeltas(usdcBuy, WALLET))).toEqual([AAPLX]);
    const usdtBuy = parsedTx({
      pre: [balance(5, WALLET, USDT, '10')],
      post: [balance(5, WALLET, USDT, '0'), balance(6, WALLET, AAPLX, '0.05')],
    });
    expect(candidateMints(walletDeltas(usdtBuy, WALLET))).toEqual([AAPLX]);
    expect(candidateMints(walletDeltas(stockSwap, WALLET)).sort()).toEqual(
      [AAPLX, TSLAX].sort(),
    );
    expect(candidateMints(walletDeltas(transferIn, WALLET))).toEqual([]);
    expect(candidateMints(walletDeltas(transferOut, WALLET))).toEqual([]);
  });

  it('sees SOL as a side only past the rent threshold', () => {
    expect(hasTwoSides(walletDeltas(solBuy, WALLET))).toBe(true);
    expect(hasTwoSides(walletDeltas(closeAndSend, WALLET))).toBe(false);
  });
});

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const SOL = 1_000_000_000;

function crypto(tx: AlchemyParsedTransaction) {
  return classifyCryptoTrades(
    'sig',
    1_000,
    walletDeltas(tx, WALLET),
    isStock,
  ).map(({ mint, side, usd, txUsd }) => ({ mint, side, usd, txUsd }));
}

describe('classifyCryptoTrades', () => {
  it('buys a token with USDC', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '100')],
      post: [
        balance(5, WALLET, USDC_MINT, '80'),
        balance(6, WALLET, BONK, '5000'),
      ],
      solChange: -RENT,
    });
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'buy', usd: 20, txUsd: 20 },
    ]);
  });

  it('counts other stablecoins at face value', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, USDT, '30'), balance(6, WALLET, JUP, '0')],
      post: [balance(5, WALLET, USDT, '5'), balance(6, WALLET, JUP, '40')],
    });
    expect(crypto(tx)).toEqual([
      { mint: JUP, side: 'buy', usd: 25, txUsd: 25 },
    ]);
  });

  it('shares the dollars when a stock is bought alongside the token', () => {
    const tx = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '100')],
      post: [
        balance(5, WALLET, USDC_MINT, '60'),
        balance(6, WALLET, BONK, '5000'),
        balance(7, WALLET, AAPLX, '0.1'),
      ],
    });
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'buy', usd: null, txUsd: 40 },
    ]);
  });

  it('sells a token for SOL without counting SOL as a trade', () => {
    const tx = parsedTx({
      pre: [balance(6, WALLET, BONK, '5000')],
      post: [balance(6, WALLET, BONK, '1000')],
      solChange: SOL / 10,
    });
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'sell', usd: null, txUsd: null },
    ]);
  });

  it('buys a token with SOL as a token buy only', () => {
    const tx = parsedTx({
      post: [balance(6, WALLET, BONK, '5000')],
      solChange: -SOL / 2 - RENT,
    });
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('treats SOL for USDC as a SOL sell, and USDC for SOL as a buy', () => {
    const sell = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '0')],
      post: [balance(5, WALLET, USDC_MINT, '150')],
      solChange: -SOL,
    });
    expect(crypto(sell)).toEqual([
      { mint: WSOL_MINT, side: 'sell', usd: 150, txUsd: 150 },
    ]);
    const buy = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '150')],
      post: [balance(5, WALLET, USDC_MINT, '0')],
      solChange: SOL,
    });
    expect(crypto(buy)).toEqual([
      { mint: WSOL_MINT, side: 'buy', usd: 150, txUsd: 150 },
    ]);
  });

  it('sees a token-to-token swap as a sell and a buy', () => {
    const tx = parsedTx({
      pre: [balance(6, WALLET, BONK, '5000'), balance(7, WALLET, JUP, '0')],
      post: [balance(6, WALLET, BONK, '0'), balance(7, WALLET, JUP, '12')],
    });
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'sell', usd: null, txUsd: null },
      { mint: JUP, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('splits a stock-for-token swap between the two kinds', () => {
    const tx = parsedTx({
      pre: [balance(6, WALLET, AAPLX, '0.25'), balance(7, WALLET, BONK, '0')],
      post: [balance(6, WALLET, AAPLX, '0'), balance(7, WALLET, BONK, '9000')],
    });
    expect(trades(tx)).toEqual([
      { mint: AAPLX, side: 'sell', usd: null, txUsd: null },
    ]);
    expect(crypto(tx)).toEqual([
      { mint: BONK, side: 'buy', usd: null, txUsd: null },
    ]);
  });

  it('ignores stock trades, stable swaps, transfers and rent', () => {
    expect(crypto(usdcBuy)).toEqual([]);
    expect(crypto(solBuy)).toEqual([]);
    expect(crypto(jupiterRoute)).toEqual([]);
    const stableSwap = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '10'), balance(6, WALLET, USDT, '0')],
      post: [
        balance(5, WALLET, USDC_MINT, '0'),
        balance(6, WALLET, USDT, '10'),
      ],
    });
    expect(crypto(stableSwap)).toEqual([]);
    const received = parsedTx({
      walletIndex: 3,
      pre: [balance(1, FRIEND_ACCOUNT, BONK, '100')],
      post: [
        balance(1, FRIEND_ACCOUNT, BONK, '0'),
        balance(6, WALLET, BONK, '100'),
      ],
    });
    expect(crypto(received)).toEqual([]);
    const sent = parsedTx({
      pre: [balance(6, WALLET, BONK, '100')],
      post: [
        balance(6, WALLET, BONK, '0'),
        balance(7, FRIEND_ACCOUNT, BONK, '100'),
      ],
      solChange: -RENT,
    });
    expect(crypto(sent)).toEqual([]);
  });
});

describe('quantities and the SOL side, for PnL', () => {
  const detail = (list: ReturnType<typeof classifyTrades>) =>
    list.map(({ mint, side, quantity, sol }) => ({
      mint,
      side,
      quantity,
      sol,
    }));
  const stockDetail = (tx: AlchemyParsedTransaction) =>
    detail(classifyTrades('sig', 1_000, walletDeltas(tx, WALLET), isStock));
  const cryptoDetail = (tx: AlchemyParsedTransaction) =>
    detail(
      classifyCryptoTrades('sig', 1_000, walletDeltas(tx, WALLET), isStock),
    );

  it('carries how much moved, in whole units', () => {
    expect(stockDetail(usdcBuy)).toEqual([
      { mint: AAPLX, side: 'buy', quantity: 0.25, sol: null },
    ]);
  });

  it('keeps the SOL paid for a stock bought with SOL, rent included', () => {
    expect(stockDetail(solBuy)).toEqual([
      {
        mint: TSLAX,
        side: 'buy',
        quantity: 0.2,
        sol: (1_000_000_000 / 2 + RENT) / 1e9,
      },
    ]);
  });

  it('has no SOL side when the other side is a token, or for a basket', () => {
    expect(stockDetail(stockSwap).map((trade) => trade.sol)).toEqual([
      null,
      null,
    ]);
  });

  it('keeps the SOL side of a token bought with SOL, and none for SOL itself', () => {
    const bought = parsedTx({
      post: [balance(6, WALLET, BONK, '5000')],
      solChange: -1_000_000_000 / 2,
    });
    expect(cryptoDetail(bought)).toEqual([
      { mint: BONK, side: 'buy', quantity: 5000, sol: 0.5 },
    ]);
    const solSold = parsedTx({
      pre: [balance(5, WALLET, USDC_MINT, '0')],
      post: [balance(5, WALLET, USDC_MINT, '150')],
      solChange: -1_000_000_000,
    });
    expect(cryptoDetail(solSold)).toEqual([
      { mint: WSOL_MINT, side: 'sell', quantity: 1, sol: null },
    ]);
  });
});
