import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { TelegramTradingStatus } from '@oren/contracts/telegram';
import type { AgentTool } from '../agent/tools/agent-tool';
import {
  grantExpired,
  TRADE_CONNECTION_TTL_MS,
} from '../mcp-auth/grant-duration';
import type { McpConnection } from '../mcp-auth/tools/mcp-tool';
import {
  McpConnectionRepository,
  TELEGRAM_CLIENT_ID,
  type McpConnectionRow,
  type McpOwner,
} from '../mcp/repositories/mcp-connection.repository';
import type { McpDelegationRow } from '../mcp/repositories/mcp-grant.repository';
import {
  MCP_RESOURCE_DEPS,
  type McpResourceDepsOrNull,
} from '../mcp/resource/mcp-resource-deps.provider';
import { telegramTradeTools } from './telegram-trade.tools';

const PREPARE_SCOPES = 'oren.read oren.trade.prepare';
const EXECUTE_SCOPES = `${PREPARE_SCOPES} oren.trade.execute`;

/** Turning on trading from Telegram needs an active signing grant first. */
export class TelegramTradingNeedsGrant extends ConflictException {
  override name = 'TelegramTradingNeedsGrant';
  constructor() {
    super('Set up an active signing grant for chat trading first.');
  }
}

function hasExecuteScope(row: McpConnectionRow): boolean {
  return row.scopes.split(/\s+/).includes('oren.trade.execute');
}

function signsInChat(row: McpConnectionRow, now = Date.now()): boolean {
  return (
    hasExecuteScope(row) &&
    row.createdAt.getTime() + TRADE_CONNECTION_TTL_MS > now
  );
}

/**
 * Whether a reply may keep using the chat's connection: it must be bound to
 * the owner's wallet, and consent to sign in chat must not have run out. An
 * expired consent would still prepare trades in chat mode that the signer
 * gate then refuses, so it is replaced with approval in Oren instead.
 */
function reusable(row: McpConnectionRow, owner: McpOwner): boolean {
  return (
    row.wallet === owner.wallet &&
    row.walletId === owner.walletId &&
    (!hasExecuteScope(row) || signsInChat(row))
  );
}

function activeGrant(
  grant: McpDelegationRow | undefined,
): grant is McpDelegationRow & { activatedAt: Date } {
  return (
    grant?.status === 'active' &&
    grant.activatedAt !== null &&
    !grantExpired(grant.expiresAt)
  );
}

function asConnection(row: McpConnectionRow): McpConnection {
  return {
    grantId: row.grantId,
    clientId: row.clientId,
    userId: row.userId,
    walletId: row.walletId,
    wallet: row.wallet,
    scopes: row.scopes,
    createdAt: row.createdAt,
    tokenScopes: new Set(row.scopes.split(/\s+/)),
  };
}

/**
 * A linked chat trades through the MCP server's trade tools under its own
 * connection row (client `oren-telegram`), so the signer gate applies the
 * same checks: an active signing grant, its limits, and consent given after
 * the grant and less than 7 days ago. Without that consent, which the user
 * turns on in Settings, every trade is approved in Oren through a link.
 * Unlinking or linking the chat again revokes the connection.
 */
@Injectable()
export class TelegramTrading {
  constructor(
    @Inject(MCP_RESOURCE_DEPS) private readonly deps: McpResourceDepsOrNull,
    private readonly connections: McpConnectionRepository,
  ) {}

  /**
   * On while the chat's consent is under 7 days old and newer than the
   * active signing grant, as the signer gate requires. Undefined while
   * signing in chat is off on this server.
   */
  async status(userId: string): Promise<TelegramTradingStatus | undefined> {
    const deps = this.deps;
    if (!deps?.gate) return undefined;
    const row = await this.connections.findActiveForClient(
      userId,
      TELEGRAM_CLIENT_ID,
    );
    if (!row || !signsInChat(row)) return { enabled: false };
    // The grant of the wallet this connection is bound to.
    const grant = await deps.grants.latestDelegation(row);
    if (!activeGrant(grant) || row.createdAt <= grant.activatedAt)
      return { enabled: false };
    return {
      enabled: true,
      until: new Date(
        row.createdAt.getTime() + TRADE_CONNECTION_TTL_MS,
      ).toISOString(),
    };
  }

  /** Lets Oren sign trades in this chat under the active signing grant, for 7 days. */
  async enable(owner: McpOwner): Promise<TelegramTradingStatus | undefined> {
    const deps = this.deps;
    if (!deps?.gate) return undefined;
    if (!activeGrant(await deps.grants.latestDelegation(owner)))
      throw new TelegramTradingNeedsGrant();
    await this.replace(owner, EXECUTE_SCOPES);
    return this.status(owner.userId);
  }

  /** Back to approving each trade in Oren. */
  async disable(userId: string): Promise<void> {
    await this.connections.replaceForClient(userId, TELEGRAM_CLIENT_ID);
  }

  /** The trade tools for one reply in the user's chat; none while MCP is off. */
  async toolsFor(owner: McpOwner): Promise<AgentTool[]> {
    if (!this.deps) return [];
    const current = await this.connections.findActiveForClient(
      owner.userId,
      TELEGRAM_CLIENT_ID,
    );
    const row =
      current && reusable(current, owner)
        ? current
        : await this.replace(owner, PREPARE_SCOPES);
    return telegramTradeTools(this.deps, asConnection(row));
  }

  private async replace(
    owner: McpOwner,
    scopes: string,
  ): Promise<McpConnectionRow> {
    const row = await this.connections.replaceForClient(
      owner.userId,
      TELEGRAM_CLIENT_ID,
      {
        grantId: `telegram_${randomUUID()}`,
        clientId: TELEGRAM_CLIENT_ID,
        userId: owner.userId,
        walletId: owner.walletId,
        wallet: owner.wallet,
        scopes,
      },
    );
    // replaceForClient returns the row whenever it is given one.
    return row!;
  }
}
