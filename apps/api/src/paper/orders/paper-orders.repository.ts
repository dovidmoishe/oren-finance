import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { PAPER_MODEL, type PaperQuoteTerms } from '../../../types/paper';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  paperAccounts,
  paperHoldings,
  paperOrders,
} from '../../database/schema';
import {
  buyFill,
  remainingCost,
  sellFill,
  type PaperOrderFill,
} from './paper-fill';
import {
  NoPaperHoldingError,
  PaperHoldingChangedError,
  PaperIdempotencyConflictError,
  PaperOrderLimitError,
} from './paper-order.errors';

export type PaperAccountRow = typeof paperAccounts.$inferSelect;
export type PaperHoldingRow = typeof paperHoldings.$inferSelect;
export type PaperOrderRow = typeof paperOrders.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const DAY_MS = 86_400_000;
export const PAPER_ORDERS_PER_DAY = 200;
const ORDERS_PAGE = 50;

export interface PaperFillRequest {
  owner: string;
  side: 'buy' | 'sell';
  assetId: string;
  ticker: string;
  mint: string;
  idempotencyKey?: string;
  /** What was asked, from `paperRequestKey`; a replayed key must match it. */
  requestKey: string;
  /** For a sell: the holding quantity it was sized from, checked under lock. */
  sizedFromRaw?: bigint;
  terms: PaperQuoteTerms;
  /** The order's explanation, from the fill the account could afford. */
  explain(fill: PaperOrderFill): string;
}

/**
 * Paper accounts, holdings and orders. A fill is one transaction under a
 * per-owner lock: the idempotency check, the daily cap, the cash or holding
 * check and the writes all see the same account state.
 */
@Injectable()
export class PaperOrdersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async account(owner: string): Promise<PaperAccountRow | undefined> {
    const [row] = await this.db
      .select()
      .from(paperAccounts)
      .where(eq(paperAccounts.ownerId, owner));
    return row;
  }

  /**
   * The account and its holdings from one snapshot, so an order committing
   * between the two reads can't count a buy twice or a sale not at all.
   */
  snapshot(owner: string): Promise<{
    account: PaperAccountRow | undefined;
    holdings: PaperHoldingRow[];
  }> {
    return this.db.transaction(
      async (tx) => {
        const [account] = await tx
          .select()
          .from(paperAccounts)
          .where(eq(paperAccounts.ownerId, owner));
        const holdings = await tx
          .select()
          .from(paperHoldings)
          .where(eq(paperHoldings.ownerId, owner))
          .orderBy(paperHoldings.ticker);
        return { account, holdings };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  holdings(owner: string): Promise<PaperHoldingRow[]> {
    return this.db
      .select()
      .from(paperHoldings)
      .where(eq(paperHoldings.ownerId, owner))
      .orderBy(paperHoldings.ticker);
  }

  async holdingForAsset(
    owner: string,
    assetId: string,
  ): Promise<PaperHoldingRow | undefined> {
    const [row] = await this.db
      .select()
      .from(paperHoldings)
      .where(
        and(
          eq(paperHoldings.ownerId, owner),
          eq(paperHoldings.assetId, assetId),
        ),
      );
    return row;
  }

  orders(owner: string, limit = ORDERS_PAGE): Promise<PaperOrderRow[]> {
    return this.db
      .select()
      .from(paperOrders)
      .where(eq(paperOrders.ownerId, owner))
      .orderBy(desc(paperOrders.createdAt))
      .limit(limit);
  }

  /** The earlier order for this key, refused if it asked for something else. */
  async findByKey(
    owner: string,
    key: string,
    requestKey: string,
  ): Promise<PaperOrderRow | undefined> {
    return earlierOrder(this.db, owner, key, requestKey);
  }

  /** Orders placed in the last day, for a cheap refusal before quoting. */
  ordersToday(owner: string, now = new Date()): Promise<number> {
    return countToday(this.db, owner, now);
  }

  /** Fills one order, or returns the earlier order with the same key. */
  fill(
    request: PaperFillRequest,
    now = new Date(),
  ): Promise<{ order: PaperOrderRow; replayed: boolean }> {
    return this.db.transaction(async (tx) => {
      const account = await lockAccount(tx, request.owner);
      if (request.idempotencyKey) {
        const earlier = await earlierOrder(
          tx,
          request.owner,
          request.idempotencyKey,
          request.requestKey,
        );
        if (earlier) return { order: earlier, replayed: true };
      }
      if ((await countToday(tx, request.owner, now)) >= PAPER_ORDERS_PER_DAY)
        throw new PaperOrderLimitError(PAPER_ORDERS_PER_DAY);

      const cash = BigInt(account.cashUsdcRaw);
      const fill =
        request.side === 'buy'
          ? await applyBuy(tx, request, cash)
          : await applySell(tx, request);
      const cashAfter = cash + fill.cashDeltaRaw;
      await tx
        .update(paperAccounts)
        .set({ cashUsdcRaw: cashAfter.toString(), updatedAt: now })
        .where(eq(paperAccounts.ownerId, request.owner));
      const [order] = await tx
        .insert(paperOrders)
        .values({
          ownerId: request.owner,
          idempotencyKey: request.idempotencyKey ?? null,
          requestKey: request.requestKey,
          side: request.side,
          assetId: request.assetId,
          ticker: request.ticker,
          mint: request.mint,
          inputRaw: fill.inputRaw.toString(),
          outputRaw: fill.outputRaw.toString(),
          feeUsdcRaw: fill.feeUsdcRaw.toString(),
          cashAfterUsdcRaw: cashAfter.toString(),
          quote: request.terms,
          costModel: PAPER_MODEL.version,
          explanation: request.explain(fill),
          createdAt: now,
        })
        .returning();
      return { order, replayed: false };
    });
  }
}

type Reader = Pick<Database, 'select' | '$count'>;

async function earlierOrder(
  db: Reader,
  owner: string,
  key: string,
  requestKey: string,
): Promise<PaperOrderRow | undefined> {
  const [row] = await db
    .select()
    .from(paperOrders)
    .where(
      and(eq(paperOrders.ownerId, owner), eq(paperOrders.idempotencyKey, key)),
    );
  if (row && row.requestKey !== requestKey)
    throw new PaperIdempotencyConflictError();
  return row;
}

function countToday(db: Reader, owner: string, now: Date): Promise<number> {
  return db.$count(
    paperOrders,
    and(
      eq(paperOrders.ownerId, owner),
      gt(paperOrders.createdAt, new Date(+now - DAY_MS)),
    ),
  );
}

/** Opens the account on first use, then holds its row until the fill commits. */
async function lockAccount(tx: Tx, owner: string): Promise<PaperAccountRow> {
  await tx
    .insert(paperAccounts)
    .values({
      ownerId: owner,
      cashUsdcRaw: PAPER_MODEL.startingUsdcRaw,
      startingUsdcRaw: PAPER_MODEL.startingUsdcRaw,
      costModel: PAPER_MODEL.version,
    })
    .onConflictDoNothing();
  const [account] = await tx
    .select()
    .from(paperAccounts)
    .where(eq(paperAccounts.ownerId, owner))
    .for('update');
  return account;
}

async function applyBuy(
  tx: Tx,
  request: PaperFillRequest,
  cash: bigint,
): Promise<PaperOrderFill> {
  const [other] = await tx
    .select({ mint: paperHoldings.mint })
    .from(paperHoldings)
    .where(
      and(
        eq(paperHoldings.ownerId, request.owner),
        eq(paperHoldings.assetId, request.assetId),
      ),
    );
  // The service buys into the held mint; one bought meanwhile can differ.
  if (other && other.mint !== request.mint)
    throw new PaperHoldingChangedError();
  const fill = buyFill(request.terms, cash);
  const spent = (fill.inputRaw + fill.feeUsdcRaw).toString();
  await tx
    .insert(paperHoldings)
    .values({
      ownerId: request.owner,
      mint: request.mint,
      assetId: request.assetId,
      ticker: request.ticker,
      quantityRaw: fill.outputRaw.toString(),
      costUsdcRaw: spent,
    })
    .onConflictDoUpdate({
      target: [paperHoldings.ownerId, paperHoldings.mint],
      set: {
        quantityRaw: sql`${paperHoldings.quantityRaw} + ${fill.outputRaw.toString()}`,
        costUsdcRaw: sql`${paperHoldings.costUsdcRaw} + ${spent}`,
        updatedAt: sql`now()`,
      },
    });
  return fill;
}

async function applySell(
  tx: Tx,
  request: PaperFillRequest,
): Promise<PaperOrderFill> {
  const where = and(
    eq(paperHoldings.ownerId, request.owner),
    eq(paperHoldings.mint, request.mint),
  );
  const [holding] = await tx
    .select()
    .from(paperHoldings)
    .where(where)
    .for('update');
  if (!holding) throw new NoPaperHoldingError(request.ticker);
  const quantity = BigInt(holding.quantityRaw);
  const sold = BigInt(request.terms.input);
  // The order was sized and quoted outside this lock. If the holding changed
  // since (such as another sell of a percent of it), the size is stale.
  if (request.sizedFromRaw !== quantity || sold > quantity)
    throw new PaperHoldingChangedError();
  const fill = sellFill(request.terms, sold === quantity);
  if (sold === quantity) await tx.delete(paperHoldings).where(where);
  else
    await tx
      .update(paperHoldings)
      .set({
        quantityRaw: (quantity - sold).toString(),
        costUsdcRaw: remainingCost(
          BigInt(holding.costUsdcRaw),
          quantity,
          sold,
        ).toString(),
        updatedAt: sql`now()`,
      })
      .where(where);
  return fill;
}
