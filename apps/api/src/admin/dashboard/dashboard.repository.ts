import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  adminAuditEvents,
  agentMessages,
  tradeFills,
  mcpConnections,
  mcpTradeIntents,
  waitlistSignups,
} from '../../database/schema';

const PAGE_SIZE = 25;

@Injectable()
export class DashboardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async activity(start: Date, end: Date) {
    const [[stock], [chat]] = await Promise.all([
      this.db
        .select({
          volumeUsd: sql<string>`coalesce(sum(${tradeFills.usdNotional}), 0)`,
          trades: sql<number>`count(distinct ${tradeFills.transactionSignature})::int`,
        })
        .from(tradeFills)
        .where(
          and(gte(tradeFills.blockTime, start), lt(tradeFills.blockTime, end)),
        ),
      this.db
        .select({
          chats: sql<number>`count(distinct ${agentMessages.threadId})::int`,
          messages: sql<number>`count(*)::int`,
        })
        .from(agentMessages)
        .where(
          and(
            eq(agentMessages.role, 'user'),
            gte(agentMessages.createdAt, start),
            lt(agentMessages.createdAt, end),
          ),
        ),
    ]);
    return {
      volumeUsd: Number(stock.volumeUsd),
      trades: stock.trades,
      ...chat,
    };
  }

  async users(page: number) {
    const rows = await this.db
      .select({
        userId: mcpConnections.userId,
        connections: sql<number>`count(*)::int`,
        activeConnections: sql<number>`count(*) filter (where ${mcpConnections.revokedAt} is null)::int`,
        firstConnectedAt: sql<string>`min(${mcpConnections.createdAt})`,
        lastConnectedAt: sql<string>`max(${mcpConnections.createdAt})`,
      })
      .from(mcpConnections)
      .groupBy(mcpConnections.userId)
      .orderBy(
        desc(sql`max(${mcpConnections.createdAt})`),
        mcpConnections.userId,
      )
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    return paged(
      rows,
      page,
      'Accounts with recorded MCP connections. This is not the complete Privy user directory.',
    );
  }

  async connections(page: number) {
    const rows = await this.db
      .select({
        grantId: mcpConnections.grantId,
        clientId: mcpConnections.clientId,
        userId: mcpConnections.userId,
        wallet: mcpConnections.wallet,
        scopes: mcpConnections.scopes,
        createdAt: mcpConnections.createdAt,
        revokedAt: mcpConnections.revokedAt,
      })
      .from(mcpConnections)
      .orderBy(desc(mcpConnections.createdAt), mcpConnections.grantId)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    return paged(
      rows,
      page,
      'Recorded OAuth connections. Not revoked does not guarantee that an access token is unexpired.',
    );
  }

  async trades(page: number) {
    const rows = await this.db
      .select({
        id: mcpTradeIntents.id,
        userId: mcpTradeIntents.userId,
        ticker: mcpTradeIntents.ticker,
        side: mcpTradeIntents.side,
        mode: mcpTradeIntents.mode,
        status: mcpTradeIntents.status,
        amountUsd: mcpTradeIntents.amountUsd,
        amountShares: mcpTradeIntents.amountShares,
        createdAt: mcpTradeIntents.createdAt,
        expiresAt: mcpTradeIntents.expiresAt,
      })
      .from(mcpTradeIntents)
      .orderBy(desc(mcpTradeIntents.createdAt), mcpTradeIntents.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    return paged(
      rows,
      page,
      'Agent trade intents only. Status is application memory; Solana remains the financial ledger. No signing or retry actions are available here.',
    );
  }

  /** Autonomous trading waitlist: totals by status and source, then the newest sign-ups. */
  async waitlist(page: number) {
    const [statuses, sources, rows] = await Promise.all([
      this.db
        .select({
          status: waitlistSignups.status,
          count: sql<number>`count(*)::int`,
        })
        .from(waitlistSignups)
        .groupBy(waitlistSignups.status),
      this.db
        .select({
          source: waitlistSignups.source,
          count: sql<number>`count(*)::int`,
        })
        .from(waitlistSignups)
        .groupBy(waitlistSignups.source)
        .orderBy(desc(sql`count(*)`)),
      this.db
        .select({
          id: waitlistSignups.id,
          email: waitlistSignups.email,
          status: waitlistSignups.status,
          source: waitlistSignups.source,
          createdAt: waitlistSignups.createdAt,
          confirmedAt: waitlistSignups.confirmedAt,
          unsubscribedAt: waitlistSignups.unsubscribedAt,
        })
        .from(waitlistSignups)
        .orderBy(desc(waitlistSignups.createdAt), waitlistSignups.id)
        .limit(PAGE_SIZE + 1)
        .offset((page - 1) * PAGE_SIZE),
    ]);
    const byStatus = Object.fromEntries(
      statuses.map(({ status, count }) => [status, count]),
    );
    return {
      ...paged(
        rows,
        page,
        'Autonomous trading waitlist. Pending sign-ups have not opened the confirmation email yet. Invites go out in batches, in the order people joined.',
      ),
      summary: {
        total: statuses.reduce((sum, { count }) => sum + count, 0),
        pending: byStatus.pending ?? 0,
        confirmed: byStatus.confirmed ?? 0,
        unsubscribed: byStatus.unsubscribed ?? 0,
        sources,
      },
    };
  }

  async audit(page: number) {
    const rows = await this.db
      .select({
        id: adminAuditEvents.id,
        actorId: adminAuditEvents.actorId,
        action: adminAuditEvents.action,
        targetId: adminAuditEvents.targetId,
        createdAt: adminAuditEvents.createdAt,
      })
      .from(adminAuditEvents)
      .orderBy(desc(adminAuditEvents.createdAt), adminAuditEvents.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    return paged(
      rows,
      page,
      'Admin access and account actions. Credentials and session values are never included.',
    );
  }
}

function paged<T>(rows: T[], page: number, note: string) {
  return {
    rows: rows.slice(0, PAGE_SIZE),
    page,
    hasNext: rows.length > PAGE_SIZE,
    note,
  };
}
