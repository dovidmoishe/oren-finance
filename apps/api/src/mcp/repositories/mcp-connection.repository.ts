import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { mcpConnections } from '../../database/schema';

export type McpConnectionRow = typeof mcpConnections.$inferSelect;
export type NewMcpConnection = typeof mcpConnections.$inferInsert;

/** The Privy user and embedded wallet a browser request proved. */
export interface McpOwner {
  userId: string;
  walletId: string;
  wallet: string;
}

/**
 * The client id of the connection a linked Telegram chat trades under. It is
 * not an OAuth client: no token is ever issued for it, so only the Telegram
 * bot, which looks the row up by the linked user, can act under it.
 */
export const TELEGRAM_CLIENT_ID = 'oren-telegram';

/** OAuth connections: one row per consented grant, bound to one wallet. */
@Injectable()
export class McpConnectionRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** The unrevoked connection an access token was issued under. */
  async findForToken(token: {
    grantId: string;
    clientId: string;
    userId: string;
  }): Promise<McpConnectionRow | undefined> {
    const [connection] = await this.db
      .select()
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.grantId, token.grantId),
          eq(mcpConnections.clientId, token.clientId),
          eq(mcpConnections.userId, token.userId),
          isNull(mcpConnections.revokedAt),
        ),
      )
      .limit(1);
    return connection;
  }

  /** Whether the grant is still live for this owner (and client, when given). */
  async isActive(
    grantId: string,
    owner: Pick<McpOwner, 'userId' | 'wallet'>,
    clientId?: string,
  ): Promise<boolean> {
    const [connection] = await this.db
      .select({ grantId: mcpConnections.grantId })
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.grantId, grantId),
          ...(clientId === undefined
            ? []
            : [eq(mcpConnections.clientId, clientId)]),
          eq(mcpConnections.userId, owner.userId),
          eq(mcpConnections.wallet, owner.wallet),
          isNull(mcpConnections.revokedAt),
        ),
      )
      .limit(1);
    return Boolean(connection);
  }

  async create(connection: NewMcpConnection): Promise<void> {
    await this.db.insert(mcpConnections).values(connection);
  }

  /** The user's newest live connection of this client. */
  async findActiveForClient(
    userId: string,
    clientId: string,
  ): Promise<McpConnectionRow | undefined> {
    const [connection] = await this.db
      .select()
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.userId, userId),
          eq(mcpConnections.clientId, clientId),
          isNull(mcpConnections.revokedAt),
        ),
      )
      .orderBy(desc(mcpConnections.createdAt))
      .limit(1);
    return connection;
  }

  /**
   * Revokes the user's live connections of this client and, when given,
   * creates the one that replaces them, in one transaction: at most one
   * stays live.
   */
  async replaceForClient(
    userId: string,
    clientId: string,
    next?: NewMcpConnection,
  ): Promise<McpConnectionRow | undefined> {
    return this.db.transaction(async (tx) => {
      await tx
        .update(mcpConnections)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(mcpConnections.userId, userId),
            eq(mcpConnections.clientId, clientId),
            isNull(mcpConnections.revokedAt),
          ),
        );
      if (!next) return undefined;
      const [row] = await tx.insert(mcpConnections).values(next).returning();
      return row;
    });
  }

  /** OAuth connections for Settings; Telegram's is managed on its own row. */
  listActiveForUser(userId: string) {
    return this.db
      .select({
        grantId: mcpConnections.grantId,
        clientId: mcpConnections.clientId,
        wallet: mcpConnections.wallet,
        scopes: mcpConnections.scopes,
        createdAt: mcpConnections.createdAt,
      })
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.userId, userId),
          ne(mcpConnections.clientId, TELEGRAM_CLIENT_ID),
          isNull(mcpConnections.revokedAt),
        ),
      );
  }

  /** Marks the user's live connection revoked; undefined when there was none. */
  async revoke(
    grantId: string,
    userId: string,
  ): Promise<{ grantId: string } | undefined> {
    const [row] = await this.db
      .update(mcpConnections)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(mcpConnections.grantId, grantId),
          eq(mcpConnections.userId, userId),
          isNull(mcpConnections.revokedAt),
        ),
      )
      .returning({ grantId: mcpConnections.grantId });
    return row;
  }
}
