import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import { transition } from '../common/state/transition';
import { limitOrderStates } from './execution-states';
import type { Database } from '../database/database.provider';
import { limitOrders } from '../database/schema';
import type {
  LimitOrderRecord,
  LimitOrderStatus,
} from '../../types/limit-order';
import type { TradeSide } from '../../types/quote';
import type { LimitZoneBasis } from '../../types/analysis';

export type LimitOrderRow = typeof limitOrders.$inferSelect;

export interface UpsertLimitOrderInput {
  walletAddress: string;
  orderKey: string;
  side: TradeSide;
  assetId?: string;
  ticker?: string;
  inputMint: string;
  outputMint: string;
  makingAmount: number;
  takingAmount: number;
  limitPriceUsd: number;
  amountUsd?: number;
  /** A new order is recorded open once its signature is verified on chain. */
  status: Extract<LimitOrderStatus, 'open' | 'awaiting_signature'>;
  basis?: LimitZoneBasis;
  openSignature?: string;
  closeSignature?: string;
  expiredAt?: Date;
}

@Injectable()
export class LimitOrderRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Record a newly opened order, or refresh the signatures of one already
   * indexed. Never re-opens an order that was filled, cancelled or expired:
   * the existing row is returned unchanged.
   */
  async upsert(input: UpsertLimitOrderInput): Promise<LimitOrderRow> {
    const existing = await this.findByOrderKey(input.orderKey);
    if (existing) {
      if (existing.walletAddress !== input.walletAddress) {
        throw new ForbiddenException(
          'This limit order does not belong to your wallet',
        );
      }
      const signatures = {
        openSignature: input.openSignature ?? existing.openSignature,
        closeSignature: input.closeSignature ?? existing.closeSignature,
        updatedAt: new Date(),
      };
      const owned = and(
        eq(limitOrders.orderKey, input.orderKey),
        eq(limitOrders.walletAddress, input.walletAddress),
      );
      if (existing.status === input.status) {
        const [row] = await this.db
          .update(limitOrders)
          .set(signatures)
          .where(and(owned, eq(limitOrders.status, input.status)))
          .returning();
        return row ?? (await this.findByOrderKey(input.orderKey)) ?? existing;
      }
      // A closed order stays closed; the caller gets its current row.
      if (!limitOrderStates.canTransition(existing.status, input.status))
        return existing;
      const moved = await transition(this.db, {
        table: limitOrders,
        machine: limitOrderStates,
        idColumn: limitOrders.orderKey,
        stateColumn: limitOrders.status,
        stateKey: 'status',
        id: input.orderKey,
        to: input.status,
        set: signatures,
        where: [eq(limitOrders.walletAddress, input.walletAddress)],
      });
      return moved ?? (await this.findByOrderKey(input.orderKey)) ?? existing;
    }

    const [row] = await this.db
      .insert(limitOrders)
      .values({
        walletAddress: input.walletAddress,
        orderKey: input.orderKey,
        side: input.side,
        assetId: input.assetId,
        ticker: input.ticker,
        inputMint: input.inputMint,
        outputMint: input.outputMint,
        makingAmount: String(input.makingAmount),
        takingAmount: String(input.takingAmount),
        limitPriceUsd: String(input.limitPriceUsd),
        amountUsd:
          input.amountUsd !== undefined ? String(input.amountUsd) : undefined,
        status: input.status,
        basis: input.basis,
        openSignature: input.openSignature,
        closeSignature: input.closeSignature,
        expiredAt: input.expiredAt,
      })
      .returning();
    return row;
  }

  /**
   * Close an indexed order (filled, cancelled, expired, failed). Returns null
   * when the order is not this wallet's or is not in a state that may move to
   * `status` (for example it was already filled); callers re-read to tell which.
   */
  async updateStatus(
    orderKey: string,
    patch: {
      status: LimitOrderStatus;
      closeSignature?: string;
    },
    walletAddress: string,
  ): Promise<LimitOrderRow | null> {
    return transition(this.db, {
      table: limitOrders,
      machine: limitOrderStates,
      idColumn: limitOrders.orderKey,
      stateColumn: limitOrders.status,
      stateKey: 'status',
      id: orderKey,
      to: patch.status,
      set: {
        ...(patch.closeSignature !== undefined
          ? { closeSignature: patch.closeSignature }
          : {}),
        updatedAt: new Date(),
      },
      where: [eq(limitOrders.walletAddress, walletAddress)],
    });
  }

  async findByOrderKey(orderKey: string): Promise<LimitOrderRow | null> {
    const rows = await this.db
      .select()
      .from(limitOrders)
      .where(eq(limitOrders.orderKey, orderKey))
      .limit(1);
    return rows[0] ?? null;
  }

  async listByWallet(walletAddress: string): Promise<LimitOrderRow[]> {
    return this.db
      .select()
      .from(limitOrders)
      .where(eq(limitOrders.walletAddress, walletAddress))
      .orderBy(desc(limitOrders.createdAt));
  }

  async listOpenByWallet(walletAddress: string): Promise<LimitOrderRow[]> {
    return this.db
      .select()
      .from(limitOrders)
      .where(
        and(
          eq(limitOrders.walletAddress, walletAddress),
          eq(limitOrders.status, 'open'),
        ),
      )
      .orderBy(desc(limitOrders.createdAt));
  }

  async listAllOpen(): Promise<LimitOrderRow[]> {
    return this.db
      .select()
      .from(limitOrders)
      .where(eq(limitOrders.status, 'open'))
      .orderBy(desc(limitOrders.updatedAt));
  }

  toRecord(row: LimitOrderRow): LimitOrderRecord {
    return {
      id: row.id,
      walletAddress: row.walletAddress,
      orderKey: row.orderKey,
      side: row.side,
      assetId: row.assetId ?? undefined,
      ticker: row.ticker ?? undefined,
      inputMint: row.inputMint,
      outputMint: row.outputMint,
      makingAmount: Number(row.makingAmount),
      takingAmount: Number(row.takingAmount),
      limitPriceUsd: Number(row.limitPriceUsd),
      amountUsd: row.amountUsd !== null ? Number(row.amountUsd) : undefined,
      status: row.status,
      basis: (row.basis as LimitZoneBasis | null) ?? undefined,
      openSignature: row.openSignature ?? undefined,
      closeSignature: row.closeSignature ?? undefined,
      expiredAt: row.expiredAt ?? undefined,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
