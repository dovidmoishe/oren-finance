import { Logger } from '@nestjs/common';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Quote } from '../../../types/quote';
import {
  enforcedMinimumOut,
  rawIn,
  reviewedTermsFor,
} from '../../execution/swap-terms';
import { rawSellReferenceUsd, rawSellShares } from '../delegated-amounts';
import { canSignInChat, delegatedModeDecision } from '../delegated-mode';
import { MAX_MCP_TRADE_USD } from '../grant-spend-limits';
import {
  defineMcpTool,
  hasScope,
  jsonResult,
  textError,
  type McpConnection,
  type McpResourceDeps,
} from './mcp-tool';
import { approvalUrl } from './trade-messages';
import type { McpDelegationRow } from '../../mcp/repositories/mcp-grant.repository';

const logger = new Logger('McpPrepareTrade');

/** The most slippage a prepared trade may allow, and the default. */
export const MAX_TRADE_SLIPPAGE_BPS = 50;

interface QuoteRequest {
  assetId: string;
  ticker: string;
  side: 'buy' | 'sell';
  amountUsd?: number;
  amount?: number;
  slippageBps: number;
  wallet: string;
}

/**
 * Chat signing can only sign Jupiter. Ask for that route first, at the
 * caller's slippage. If Jupiter has no route, fall back to best-of so the
 * user can still review in the browser.
 */
async function quoteFor(
  deps: McpResourceDeps,
  request: QuoteRequest,
  chatSigning: boolean,
): Promise<Quote> {
  if (!chatSigning) return deps.execution.getQuote(request);
  try {
    return await deps.execution.getQuote({ ...request, jupiterOnly: true });
  } catch (error) {
    // Documented fallback: Jupiter had no signable route; best-of may still
    // be reviewed in the browser.
    logger.debug({
      msg: 'Jupiter-only quote unavailable; using best-of for review',
      assetId: request.assetId,
      error: error instanceof Error ? error.name : 'Error',
    });
    return deps.execution.getQuote(request);
  }
}

/** Sell amounts in exact units plus the USD figures the grant budget uses. */
function sellTerms(
  quote: Quote,
  maxIn: string,
  stockDecimals: number,
  price: number | null | undefined,
) {
  const normalizedShares = rawSellShares(maxIn, stockDecimals);
  const referenceValueUsd =
    price && Number.isFinite(price) && price > 0
      ? rawSellReferenceUsd(maxIn, normalizedShares, stockDecimals, price)
      : null;
  const quotedProceedsUsd =
    Number.isFinite(quote.outputAmount) && quote.outputAmount > 0
      ? (Math.ceil(quote.outputAmount * 1_000_000) / 1_000_000).toFixed(6)
      : null;
  return { normalizedShares, referenceValueUsd, quotedProceedsUsd };
}

const NO_SELL_TERMS = {
  normalizedShares: null,
  referenceValueUsd: null,
  quotedProceedsUsd: null,
};

function executeEnabledFor(
  deps: McpResourceDeps,
  connection: McpConnection,
  side: 'buy' | 'sell',
): boolean {
  return Boolean(
    deps.gate &&
    deps.delegatedSides?.[side] &&
    connection.tokenScopes.has('oren.trade.execute'),
  );
}

type Decision = ReturnType<typeof delegatedModeDecision>;

/** Browser-mode fields: why chat signing was not used and where to fix it. */
function browserFields(
  deps: McpResourceDeps,
  decision: Decision,
  delegation: McpDelegationRow | undefined,
  intentId: string,
) {
  const reason = decision.browserReason;
  return {
    browserReason: reason,
    message: decision.message,
    ...(reason === 'delegation_expired'
      ? { signingGrantExpiresAt: delegation?.expiresAt?.toISOString() }
      : {}),
    ...(reason === 'delegation_expired' ||
    reason === 'delegation_policy_changed' ||
    reason === 'execute_consent_outdated'
      ? {
          signingSettingsUrl: `${deps.oauth.appOrigin}/settings/mcp#chat-trading`,
        }
      : {}),
    approvalUrl: approvalUrl(deps, intentId),
  };
}

type PrepareTradeInput = {
  assetId: string;
  side: 'buy' | 'sell';
  amountUsd?: number;
  amountShares?: number;
  slippageBps: number;
};

async function prepareTrade(
  deps: McpResourceDeps,
  input: PrepareTradeInput,
  connection: McpConnection,
): Promise<CallToolResult> {
  const { assetId, side, amountUsd, amountShares, slippageBps } = input;
  const executeEnabled = executeEnabledFor(deps, connection, side);
  const delegation = executeEnabled
    ? await deps.grants.latestDelegation(connection)
    : undefined;
  const grantCheck = {
    executeEnabled,
    signerPolicyId: deps.signerPolicyId,
    slippageBps,
    side,
    delegation,
    connectionCreatedAt: connection.createdAt,
  };
  const quote = await quoteFor(
    deps,
    {
      assetId,
      ticker: '',
      side,
      amountUsd,
      amount: amountShares,
      slippageBps,
      wallet: connection.wallet,
    },
    canSignInChat(grantCheck),
  );
  const maxIn = rawIn(quote);
  const minOut = enforcedMinimumOut(quote);
  const reviewed = reviewedTermsFor(quote);
  if (!maxIn || minOut === undefined || !reviewed)
    return textError('The route has no verifiable trade amounts.');
  // Sells read the stock price before the precision check.
  const stock =
    side === 'sell' ? await deps.market.getStock(quote.assetId) : undefined;
  const stockDecimals = quote.variant.decimals;
  if (stockDecimals === undefined)
    return textError(
      'Token precision for this stock is unavailable. Try again shortly.',
    );
  const terms =
    side === 'sell'
      ? sellTerms(quote, maxIn, stockDecimals, stock?.price)
      : NO_SELL_TERMS;
  const decision = delegatedModeDecision({
    ...grantCheck,
    provider: quote.provider,
    sellPriced: Boolean(terms.referenceValueUsd && terms.quotedProceedsUsd),
  });
  // A delegated decision implies an active delegation row.
  const delegationId = decision.delegated ? delegation?.id : undefined;
  const mode = delegationId !== undefined ? 'delegated' : 'browser';
  const intent = await deps.intents.create({
    grantId: connection.grantId,
    clientId: connection.clientId,
    userId: connection.userId,
    wallet: connection.wallet,
    assetId: quote.assetId,
    ticker: quote.ticker,
    side,
    stockMint: quote.variant.mint,
    amountUsd: side === 'buy' ? (amountUsd?.toFixed(6) ?? null) : null,
    amountShares: terms.normalizedShares,
    maxInRaw: maxIn,
    minOutRaw: minOut.toString(),
    referenceValueUsd: terms.referenceValueUsd,
    quotedProceedsUsd: terms.quotedProceedsUsd,
    mode,
    delegationId: delegationId ?? null,
    reviewedTerms: { ...reviewed },
    slippageBps,
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  return jsonResult({
    intentId: intent.id,
    side,
    ticker: quote.ticker,
    stockMint: quote.variant.mint,
    stockDecimals,
    amountUsd,
    amountShares:
      terms.normalizedShares === null
        ? undefined
        : Number(terms.normalizedShares),
    minOutRaw: minOut.toString(),
    referenceValueUsd: terms.referenceValueUsd,
    quotedProceedsUsd: terms.quotedProceedsUsd,
    maxInRaw: maxIn,
    slippageBps,
    expiresAt: intent.expiresAt.toISOString(),
    ...(quote.marketSession ? { marketSession: quote.marketSession } : {}),
    mode,
    signingGrant: decision.signingGrant,
    ...(mode === 'delegated'
      ? {}
      : browserFields(deps, decision, delegation, intent.id)),
  });
}

export const prepareTradeTool = defineMcpTool({
  name: 'prepare_trade',
  title: 'Prepare stock trade',
  description:
    'Prepare a USDC stock buy or stock sell. In-chat signing quotes Jupiter. When mode is delegated, call execute_trade. When mode is browser, relay the returned message and browserReason. Share signingSettingsUrl when present to restore in-chat execution. approvalUrl is for signing only this trade in the browser.',
  inputSchema: z.object({
    assetId: z.string().trim().min(1).max(80),
    side: z.enum(['buy', 'sell']),
    amountUsd: z.number().finite().min(0.01).max(MAX_MCP_TRADE_USD).optional(),
    amountShares: z.number().finite().positive().max(1_000_000_000).optional(),
    slippageBps: z
      .number()
      .int()
      .min(1)
      .max(MAX_TRADE_SLIPPAGE_BPS)
      .default(MAX_TRADE_SLIPPAGE_BPS),
  }),
  annotations: { destructiveHint: false },
  available: hasScope('oren.trade.prepare'),
  handler: async (deps, input, { connection }) => {
    const { side, amountUsd, amountShares } = input;
    if (
      (side === 'buy' &&
        (amountUsd === undefined || amountShares !== undefined)) ||
      (side === 'sell' &&
        (amountShares === undefined || amountUsd !== undefined))
    )
      return textError('Use amountUsd for buys or amountShares for sells.');
    return prepareTrade(deps, input, connection);
  },
});
