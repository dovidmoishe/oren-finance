import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { PaperRunStarter } from '../../../strategies/paper-run-starter';
import type { StrategyDraftService } from '../../../strategies/strategy-drafts.service';
import type { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import type { StrategyTestService } from '../../../strategies/strategy-tests.service';
import type { StrategyTestStore } from '../../../strategies/strategy-tests.store';
import type { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import type { StrategyWatchStore } from '../../../strategies/strategy-watch.store';
import type { McpResourceDeps, McpToolContext } from '../mcp-tool';
import { textError } from '../mcp-tool';

const logger = new Logger('McpTools');

/**
 * Playbooks (strategies) and agents (their paper runs) for MCP clients. Every
 * call is the connection's user; tools never take an owner. Paper only:
 * nothing here signs, holds a wallet or moves money.
 */
export interface McpPlaybooks {
  /** Whether strategies are on for this user (STRATEGY_USERS or everyone). */
  enabledFor(userId: string): boolean;
  versions: Pick<StrategyVersionStore, 'listStrategies' | 'versionView'> & {
    /** The store skips the ownership check when no owner is passed; here it is required. */
    card(
      versionId: string,
      ownerId: string,
    ): ReturnType<StrategyVersionStore['card']>;
  };
  runs: Pick<
    StrategyRunStore,
    'listRuns' | 'events' | 'changeLocked' | 'hold' | 'lift' | 'endRun'
  > & {
    /** The store skips the ownership check when no owner is passed; here it is required. */
    getRun(
      runId: string,
      ownerId: string,
    ): ReturnType<StrategyRunStore['getRun']>;
  };
  starter: Pick<PaperRunStarter, 'start'>;
  drafts: Pick<StrategyDraftService, 'create' | 'revise' | 'get' | 'list'>;
  tests: Pick<StrategyTestService, 'start' | 'get'>;
  testRecords: Pick<StrategyTestStore, 'list'>;
  watch: Pick<StrategyWatchStore, 'open'>;
}

/** Plain-language rule for every playbook reply the client's model reads. */
export const NO_CLAIMS =
  'Describe the rules and their trade-offs only. Never say or imply a playbook will make money or beat the market.';

export const PAPER_ONLY =
  'Paper only: agents trade 10,000 virtual USD at live quotes and never touch a wallet.';

export const uuid = (label: string) =>
  z.uuid({ message: `${label} must be an id from Oren` });

export const ticker = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9.]{0,9}$/, 'Expected a stock ticker such as QQQ');

/** A flat object of playbook params: every value a number or a string. */
export const paramsSchema = z.record(
  z.string().max(64),
  z.union([z.string().max(200), z.number().finite()]),
);

/** Offered when the connection may read and strategies are on for its user. */
export const readsPlaybooks =
  (scope: string) =>
  ({ connection }: McpToolContext, deps: McpResourceDeps): boolean =>
    connection.tokenScopes.has(scope) &&
    !!deps.playbooks?.enabledFor(connection.userId);

/** Agent and playbook writes stay paper; they ride the prepare scope. */
export const PLAYBOOK_READ_SCOPE = 'oren.read';
export const PLAYBOOK_WRITE_SCOPE = 'oren.trade.prepare';

/** Runs one playbook call as the connection's user, when playbooks are on for them. */
export async function playbookCall(
  tool: string,
  deps: McpResourceDeps,
  context: McpToolContext,
  run: (playbooks: McpPlaybooks, owner: string) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  const playbooks = deps.playbooks;
  const owner = context.connection.userId;
  if (!playbooks?.enabledFor(owner))
    return textError(
      'Playbooks and agents are not available for this account.',
    );
  return refusalsAsErrors(tool, context, () => run(playbooks, owner));
}

/**
 * A refusal the services raise (not found, bad input, over a limit, no quote
 * right now) goes back as its own message; anything else is logged with the
 * tool and answered with a generic line, so internals never reach the client.
 */
export async function refusalsAsErrors(
  tool: string,
  context: McpToolContext,
  run: () => Promise<CallToolResult>,
  /** A server-side failure whose message is fixed and safe to show, such as "no quote right now". */
  safeToShow: (error: HttpException) => boolean = () => false,
): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof HttpException &&
      (error.getStatus() < Number(HttpStatus.INTERNAL_SERVER_ERROR) ||
        safeToShow(error))
    )
      return textError(error.message);
    logger.warn({
      msg: 'MCP tool failed',
      tool,
      grantId: context.connection.grantId,
      error: error instanceof Error ? error.name : 'Error',
    });
    return textError('Oren could not finish that. Try again shortly.');
  }
}
