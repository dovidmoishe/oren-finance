/** Hand-built parsed transactions for the Wrapped specs. */
import type {
  AlchemyParsedTokenBalance,
  AlchemyParsedTransaction,
} from '../alchemy/alchemy.types';
import { USDC_MINT } from '../config/constants';
import { WSOL_MINT } from '../wrapped/wrapped.trades';

export const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
export const POOL = 'HyaB3W9q6XdA5xwpU4XnSZV94htfmbmqJXZcEbRaJutt';
export const JUPITER_AUTHORITY = 'GGztQqQ6pCPaJQnNpXBgELr5cs3WwDakRbh1iEMzjgSJ';
export const FRIEND = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
export const AAPLX = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
export const TSLAX = 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB';
export const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
export { USDC_MINT, WSOL_MINT };

const DECIMALS: Record<string, number> = {
  [AAPLX]: 8,
  [TSLAX]: 8,
  [USDC_MINT]: 6,
  [USDT]: 6,
  [WSOL_MINT]: 9,
};

/** A token account balance, `amount` in whole units ("0.25"). */
export function balance(
  accountIndex: number,
  owner: string,
  mint: string,
  amount: string,
): AlchemyParsedTokenBalance {
  const decimals = DECIMALS[mint] ?? 6;
  const [whole, fraction = ''] = amount.split('.');
  const raw = BigInt(whole + fraction.padEnd(decimals, '0')).toString();
  return {
    accountIndex,
    mint,
    owner,
    uiTokenAmount: {
      amount: raw,
      decimals,
      uiAmount: Number(amount),
      uiAmountString: amount,
    },
  };
}

export const FEE = 5_000;
export const RENT = 2_039_280;
const LAMPORTS = 1_000_000_000;

/**
 * A parsed transaction. The wallet is account 0 (the fee payer) unless `walletIndex` says
 * otherwise; `solChange` is the wallet's lamport change before the fee.
 */
export function parsedTx(options: {
  pre?: AlchemyParsedTokenBalance[];
  post?: AlchemyParsedTokenBalance[];
  solChange?: number;
  walletIndex?: number;
  err?: unknown;
  stringKeys?: boolean;
  blockTime?: number;
}): AlchemyParsedTransaction {
  const walletIndex = options.walletIndex ?? 0;
  const keys = [FRIEND, POOL, JUPITER_AUTHORITY, 'Acct4', 'Acct5'];
  keys.splice(walletIndex, 0, WALLET);
  const pre = keys.map(() => 10 * LAMPORTS);
  const post = [...pre];
  post[walletIndex] += options.solChange ?? 0;
  post[0] -= FEE;
  return {
    slot: 1,
    blockTime: options.blockTime ?? 1_767_225_600,
    transaction: {
      message: {
        accountKeys: options.stringKeys
          ? keys
          : keys.map((pubkey, index) => ({ pubkey, signer: index === 0 })),
        instructions: [],
      },
    },
    meta: {
      err: options.err ?? null,
      fee: FEE,
      preBalances: pre,
      postBalances: post,
      preTokenBalances: options.pre ?? [],
      postTokenBalances: options.post ?? [],
    },
  };
}

/** Buys 0.25 AAPLx for 50 USDC, opening the AAPLx account. */
export const usdcBuy = parsedTx({
  pre: [balance(5, WALLET, USDC_MINT, '100')],
  post: [
    balance(5, WALLET, USDC_MINT, '50'),
    balance(6, WALLET, AAPLX, '0.25'),
  ],
  solChange: -RENT,
});

/** Sells 0.1 AAPLx for 30.5 USDC. */
export const usdcSell = parsedTx({
  pre: [balance(5, WALLET, USDC_MINT, '1'), balance(6, WALLET, AAPLX, '0.25')],
  post: [
    balance(5, WALLET, USDC_MINT, '31.5'),
    balance(6, WALLET, AAPLX, '0.15'),
  ],
});

/** Buys TSLAx with 0.5 SOL wrapped into a temporary account that closes in the same tx. */
export const solBuy = parsedTx({
  pre: [],
  post: [balance(6, WALLET, TSLAX, '0.2')],
  solChange: -LAMPORTS / 2 - RENT,
});

/** Swaps AAPLx straight into TSLAx. */
export const stockSwap = parsedTx({
  pre: [balance(6, WALLET, AAPLX, '0.15'), balance(7, WALLET, TSLAX, '0.2')],
  post: [balance(6, WALLET, AAPLX, '0'), balance(7, WALLET, TSLAX, '0.31')],
});

/** Someone sends the wallet AAPLx and pays for the account. */
export const transferIn = parsedTx({
  walletIndex: 3,
  pre: [balance(1, FRIEND, AAPLX, '1')],
  post: [balance(1, FRIEND, AAPLX, '0.5'), balance(6, WALLET, AAPLX, '0.5')],
});

/** The wallet sends AAPLx to a friend and pays the friend's account rent. */
export const transferOut = parsedTx({
  pre: [balance(6, WALLET, AAPLX, '0.5')],
  post: [balance(6, WALLET, AAPLX, '0'), balance(7, FRIEND, AAPLX, '0.5')],
  solChange: -RENT,
});

/** A failed swap: balances unchanged, only the fee spent. */
export const failedSwap = parsedTx({
  err: { InstructionError: [2, { Custom: 6001 }] },
  pre: [balance(5, WALLET, USDC_MINT, '100')],
  post: [balance(5, WALLET, USDC_MINT, '100')],
});

/**
 * An Oren-style Jupiter route: USDC -> USDT -> AAPLx through two pools. The wallet's own
 * USDT account is a hop that nets to zero; pool and router accounts move too, but they
 * belong to others. Account keys are plain strings, as some versions return them.
 */
export const jupiterRoute = parsedTx({
  stringKeys: true,
  pre: [
    balance(5, WALLET, USDC_MINT, '40'),
    balance(6, WALLET, USDT, '0'),
    balance(8, POOL, USDC_MINT, '1000'),
    balance(9, POOL, USDT, '1000'),
    balance(10, JUPITER_AUTHORITY, USDT, '5'),
    balance(11, POOL, AAPLX, '10'),
  ],
  post: [
    balance(5, WALLET, USDC_MINT, '15'),
    balance(6, WALLET, USDT, '0'),
    balance(7, WALLET, AAPLX, '0.1'),
    balance(8, POOL, USDC_MINT, '1025'),
    balance(9, POOL, USDT, '975'),
    balance(10, JUPITER_AUTHORITY, USDT, '30'),
    balance(11, POOL, AAPLX, '9.9'),
  ],
  solChange: -RENT,
});

/** An Oren basket: 100 USDC split across AAPLx and TSLAx in one transaction. */
export const basketBuy = parsedTx({
  pre: [balance(5, WALLET, USDC_MINT, '100')],
  post: [
    balance(5, WALLET, USDC_MINT, '0'),
    balance(6, WALLET, AAPLX, '0.2'),
    balance(7, WALLET, TSLAX, '0.1'),
  ],
});

/** Sells all TSLAx for SOL and closes the account, getting its rent back too. */
export const solSell = parsedTx({
  pre: [balance(7, WALLET, TSLAX, '0.31')],
  post: [],
  solChange: LAMPORTS / 4 + RENT,
});

/** Sends away the last AAPLx and closes the account: only rent comes back. */
export const closeAndSend = parsedTx({
  pre: [balance(6, WALLET, AAPLX, '0.1')],
  post: [balance(7, FRIEND, AAPLX, '0.1')],
  solChange: RENT,
});
