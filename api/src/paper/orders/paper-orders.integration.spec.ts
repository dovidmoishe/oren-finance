import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { PAPER_MODEL } from '../../../types/paper';
import * as schema from '../../database/schema';
import type { TokensService } from '../../tokens/tokens.service';
import type { PaperService } from '../paper.service';
import {
  InsufficientPaperCashError,
  PaperHoldingChangedError,
} from './paper-order.errors';
import { PaperOrdersRepository } from './paper-orders.repository';
import { PaperOrdersService } from './paper-orders.service';

const url = process.env.PAPER_TEST_DATABASE_URL;
const MINT = 'NVDAxMint1111111111111111111111111111111111';
const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);

/**
 * A $100 stock with 8 decimals: one USDC base unit (1e-6 USD) buys one token
 * base unit (1e-8 shares), and sells back the same, before the cost model.
 */
const route = jest.fn((mint: string, side: 'buy' | 'sell', amount: bigint) =>
  Promise.resolve({
    inputMint: side === 'buy' ? 'USDC' : mint,
    outputMint: side === 'buy' ? mint : 'USDC',
    input: amount.toString(),
    quotedOutput: amount.toString(),
    minimumOutput: amount.toString(),
    slot: 1,
    requestedAt: Date.now(),
    receivedAt: Date.now(),
  }),
);
const tokens = {
  getStock: (id: string) =>
    Promise.resolve({
      id,
      ticker: 'NVDA',
      variants: [{ mint: MINT, tradable: true, decimals: 8, liquidity: 1 }],
    }),
};
/** Net output under the cost model's allowance, as the fill computes it. */
const net = (raw: bigint) =>
  (raw * BigInt(10000 - PAPER_MODEL.costAllowanceBps)) / 10000n;

(url ? describe : describe.skip)('paper orders on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let repo: PaperOrdersRepository;
  let service: PaperOrdersService;
  const namespace = 'paper_orders_' + randomUUID().replaceAll('-', '');

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
      throw new Error('Use a disposable local database');
    admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe('create schema ' + namespace);
    client = postgres(url!, {
      connection: { search_path: namespace },
      onnotice: () => {},
      max: 6,
    });
    await client.unsafe(
      readFileSync(
        resolve(__dirname, '../../../lib/db/migrations/0062_paper_orders.sql'),
        'utf8',
      ).replaceAll('--> statement-breakpoint', ''),
    );
    repo = new PaperOrdersRepository(drizzle(client, { schema }));
    service = new PaperOrdersService(
      repo,
      // The fakes implement the one method each the service calls.
      { route } as unknown as PaperService,
      tokens as unknown as TokensService,
    );
  });

  afterAll(async () => {
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  const cash = async (owner: string) =>
    BigInt((await repo.account(owner))!.cashUsdcRaw);

  it('buys, sells half and sells the rest, keeping cash, shares and cost exact', async () => {
    const owner = 'buyer';
    const bought = await service.place(owner, {
      side: 'buy',
      assetId: 'nvda',
      amountUsd: 1000,
    });
    const spent = 1_000_000_000n;
    const shares = net(spent);
    expect(bought.explanation).toBe(
      `Paper bought ${(Number(shares) / 1e8).toFixed(4)} NVDA for $1000.00 at a live Jupiter quote, less a 1 bp cost allowance and a $0.01 fee.`,
    );
    expect(await cash(owner)).toBe(10_000_000_000n - spent - FEE);

    await service.place(owner, { side: 'sell', assetId: 'nvda', percent: 50 });
    const [half] = await repo.holdings(owner);
    expect(BigInt(half.quantityRaw)).toBe(shares - shares / 2n);
    expect(BigInt(half.costUsdcRaw)).toBe(
      spent + FEE - ((spent + FEE) * (shares / 2n)) / shares,
    );
    expect(route).toHaveBeenLastCalledWith(
      MINT,
      'sell',
      shares / 2n,
      'priority',
    );

    await service.place(owner, { side: 'sell', assetId: 'nvda', percent: 100 });
    expect(await repo.holdings(owner)).toEqual([]);
    expect(await cash(owner)).toBe(
      10_000_000_000n -
        spent -
        FEE +
        (net(shares / 2n) - FEE) +
        (net(shares - shares / 2n) - FEE),
    );
    expect(await repo.orders(owner)).toHaveLength(3);
  });

  it('fills a retried order once, even when both tries arrive together', async () => {
    const owner = 'retrier';
    const order = {
      side: 'buy' as const,
      assetId: 'nvda',
      amountUsd: 250,
      idempotencyKey: 'retry-key-0001',
    };
    const [a, b] = await Promise.all([
      service.place(owner, order),
      service.place(owner, order),
    ]);
    expect(a.orderId).toBe(b.orderId);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(await repo.orders(owner)).toHaveLength(1);
    expect(await cash(owner)).toBe(10_000_000_000n - 250_000_000n - FEE);
  });

  it('never spends more cash than the account has under concurrent buys', async () => {
    const owner = 'spender';
    // Each buy passes the cheap check alone; together they overspend.
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        service.place(owner, { side: 'buy', assetId: 'nvda', amountUsd: 3000 }),
      ),
    );
    const filled = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected');
    expect(filled).toHaveLength(3);
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(InsufficientPaperCashError);
    expect(await cash(owner)).toBe(
      10_000_000_000n - 3n * (3_000_000_000n + FEE),
    );
  });

  it('refuses a sell whose holding shrank after it was priced, and writes nothing', async () => {
    const owner = 'racer';
    await service.place(owner, {
      side: 'buy',
      assetId: 'nvda',
      amountUsd: 100,
    });
    const [holding] = await repo.holdings(owner);
    const before = await cash(owner);
    await expect(
      repo.fill({
        owner,
        side: 'sell',
        assetId: 'nvda',
        ticker: 'NVDA',
        mint: MINT,
        terms: {
          inputMint: MINT,
          outputMint: 'USDC',
          input: (BigInt(holding.quantityRaw) + 1n).toString(),
          quotedOutput: '100000000',
          minimumOutput: '100000000',
          slot: 1,
        },
        explain: () => 'sold',
      }),
    ).rejects.toBeInstanceOf(PaperHoldingChangedError);
    expect(await cash(owner)).toBe(before);
    expect(await repo.holdings(owner)).toEqual([holding]);
    expect(await repo.orders(owner)).toHaveLength(1);
  });

  it('values the account at live sell quotes and shows an unpriced holding as unknown', async () => {
    const owner = 'valued';
    await service.place(owner, {
      side: 'buy',
      assetId: 'nvda',
      amountUsd: 500,
    });
    const priced = await service.account(owner);
    expect(priced.holdings[0].valueUsd).not.toBeNull();
    expect(priced.totalValueUsd).toBeCloseTo(
      priced.cashUsd + priced.holdings[0].valueUsd!,
      6,
    );

    route.mockRejectedValueOnce(new Error('jupiter down'));
    const unpriced = await service.account(owner);
    expect(unpriced.holdings[0].valueUsd).toBeNull();
    expect(unpriced.totalValueUsd).toBeNull();
    expect(unpriced.changeSinceStartUsd).toBeNull();
  });
});
