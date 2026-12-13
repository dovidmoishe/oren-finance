import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { createHash } from 'node:crypto';
import { StrategySecretUnreadableError } from './strategy-secrets.errors';
import {
  strategyKeyErasure,
  strategyOwnerKeys,
} from '../../database/strategy-secrets.schema';

export type OwnerKeyRow = typeof strategyOwnerKeys.$inferSelect;

/** Wrapped owner data keys (`strategy_owner_keys`). Never sees an unwrapped key. */
@Injectable()
export class StrategyOwnerKeyRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async active(ownerId: string): Promise<OwnerKeyRow | null> {
    const [row] = await this.db
      .select()
      .from(strategyOwnerKeys)
      .where(
        and(
          eq(strategyOwnerKeys.ownerId, ownerId),
          isNull(strategyOwnerKeys.retiredAt),
        ),
      );
    return row ?? null;
  }

  async get(ownerId: string, version: number): Promise<OwnerKeyRow | null> {
    const [row] = await this.db
      .select()
      .from(strategyOwnerKeys)
      .where(
        and(
          eq(strategyOwnerKeys.ownerId, ownerId),
          eq(strategyOwnerKeys.version, version),
        ),
      );
    return row ?? null;
  }

  /** The owner's first key. When two callers race, both get the one that won. */
  async createFirst(
    ownerId: string,
    kekId: string,
    wrappedKey: string,
  ): Promise<OwnerKeyRow> {
    return this.db.transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      await tx
        .insert(strategyOwnerKeys)
        .values({ ownerId, version: 1, kekId, wrappedKey })
        .onConflictDoNothing();
      const [row] = await tx
        .select()
        .from(strategyOwnerKeys)
        .where(
          and(
            eq(strategyOwnerKeys.ownerId, ownerId),
            isNull(strategyOwnerKeys.retiredAt),
          ),
        );
      if (!row) throw new StrategySecretUnreadableError('owner_key_missing');
      return row;
    });
  }

  /**
   * Retires the active key and adds the next version, under a per-owner lock
   * so two rotations never both win. `wrap` seals the new key for `version`.
   */
  async rotate(
    ownerId: string,
    kekId: string,
    wrap: (version: number) => string,
  ): Promise<OwnerKeyRow> {
    return this.db.transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const [{ latest }] = await tx
        .select({ latest: sql<number>`coalesce(max(version), 0)::int` })
        .from(strategyOwnerKeys)
        .where(eq(strategyOwnerKeys.ownerId, ownerId));
      await tx
        .update(strategyOwnerKeys)
        .set({ retiredAt: new Date() })
        .where(
          and(
            eq(strategyOwnerKeys.ownerId, ownerId),
            isNull(strategyOwnerKeys.retiredAt),
          ),
        );
      const version = latest + 1;
      const [row] = await tx
        .insert(strategyOwnerKeys)
        .values({ ownerId, version, kekId, wrappedKey: wrap(version) })
        .returning();
      return row;
    });
  }

  /** Keys still wrapped by a master key other than `activeKekId`, oldest first. */
  async wrappedByOther(
    activeKekId: string,
    limit: number,
  ): Promise<OwnerKeyRow[]> {
    return this.db
      .select()
      .from(strategyOwnerKeys)
      .where(ne(strategyOwnerKeys.kekId, activeKekId))
      .orderBy(asc(strategyOwnerKeys.createdAt))
      .limit(limit);
  }

  /** Replaces a key's wrapping only if nobody rewrapped it since it was read. */
  async rewrap(
    row: OwnerKeyRow,
    kekId: string,
    wrappedKey: string,
  ): Promise<boolean> {
    const updated = await this.db
      .update(strategyOwnerKeys)
      .set({ kekId, wrappedKey })
      .where(
        and(
          eq(strategyOwnerKeys.ownerId, row.ownerId),
          eq(strategyOwnerKeys.version, row.version),
          eq(strategyOwnerKeys.kekId, row.kekId),
        ),
      )
      .returning({ version: strategyOwnerKeys.version });
    return updated.length > 0;
  }

  /** Retired versions, or only those retired before `retiredBefore`. */
  async retiredVersions(
    ownerId: string,
    retiredBefore?: Date,
  ): Promise<number[]> {
    const rows = await this.db
      .select({ version: strategyOwnerKeys.version })
      .from(strategyOwnerKeys)
      .where(
        and(
          eq(strategyOwnerKeys.ownerId, ownerId),
          isNotNull(strategyOwnerKeys.retiredAt),
          retiredBefore && lt(strategyOwnerKeys.retiredAt, retiredBefore),
        ),
      );
    return rows.map((r) => r.version);
  }

  /**
   * Deletes a key only if it was retired before `retiredBefore`. The age is
   * part of the delete itself, so no caller can destroy a key a write in
   * flight may still have sealed with. False when nothing was deleted.
   */
  async deleteVersion(
    ownerId: string,
    version: number,
    retiredBefore: Date,
  ): Promise<boolean> {
    const rows = await this.db
      .delete(strategyOwnerKeys)
      .where(
        and(
          eq(strategyOwnerKeys.ownerId, ownerId),
          eq(strategyOwnerKeys.version, version),
          lt(strategyOwnerKeys.retiredAt, retiredBefore),
        ),
      )
      .returning({ version: strategyOwnerKeys.version });
    return rows.length > 0;
  }

  /** Whether the owner's keys were destroyed for good (`deleteAll`). */
  async erased(ownerId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ at: strategyKeyErasure.erasedAt })
      .from(strategyKeyErasure)
      .where(eq(strategyKeyErasure.ownerDigest, ownerDigest(ownerId)));
    return row !== undefined;
  }

  /** Deletes every key the owner has. Returns how many. */
  async deleteAll(ownerId: string): Promise<number> {
    return this.db.transaction(async (tx) => {
      await lockOwner(tx, ownerId, true);
      await tx
        .insert(strategyKeyErasure)
        .values({ ownerDigest: ownerDigest(ownerId) })
        .onConflictDoNothing();
      const rows = await tx
        .delete(strategyOwnerKeys)
        .where(eq(strategyOwnerKeys.ownerId, ownerId))
        .returning({ version: strategyOwnerKeys.version });
      return rows.length;
    });
  }
}

const ownerDigest = (id: string) =>
  createHash('sha256')
    .update('strategy-erasure:' + id)
    .digest('hex');
async function lockOwner(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  ownerId: string,
  erasing = false,
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${'strategy_owner_keys:' + ownerId}))`,
  );
  if (erasing) return;
  const [deleted] = await tx
    .select()
    .from(strategyKeyErasure)
    .where(eq(strategyKeyErasure.ownerDigest, ownerDigest(ownerId)));
  if (deleted) throw new StrategySecretUnreadableError('owner_erased');
}
