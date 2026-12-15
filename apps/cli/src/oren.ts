import {
  Client,
  SdkErrorCode,
  SdkHttpError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from '@modelcontextprotocol/client';
import { refreshSession, SignInRequiredError, sessionAuth } from './auth.ts';
import { AGENT_URL, API_ORIGIN, MCP_URL } from './config.ts';

export interface Position {
  assetId: string;
  ticker: string;
  name: string;
  currentPrice: number;
  changePercent: number;
  quantity: number;
  valueUsd: number;
  allocationPercent: number;
  availableAmount: number;
}

export interface Portfolio {
  walletAddress: string;
  totalValueUsd: number;
  absoluteChangeUsd: number;
  percentChange: number;
  cashValueUsd?: number;
  positions: Position[];
}

export interface StockHit {
  id: string;
  ticker: string;
  name: string;
  price?: number;
  priceChange24h?: number;
}

export interface StockDetail extends StockHit {
  variants: { mint: string; decimals?: number; tradable: boolean }[];
}

export interface Analysis {
  opportunityScore: number;
  signals: { rsi14?: number; momentum7d?: number; momentum30d?: number; sma20?: number; sma50?: number };
  highlights: string[];
  summary: string;
}

export type ChartRange = '1D' | '1W' | '1M' | '1Y';

/** One close: when (ms since epoch) and the price. */
export interface Point {
  t: number;
  c: number;
}

export interface PreparedTrade {
  intentId: string;
  side: 'buy' | 'sell';
  ticker: string;
  stockMint: string;
  stockDecimals?: number;
  amountUsd?: number;
  amountShares?: number;
  minOutRaw: string;
  slippageBps: number;
  expiresAt: string;
  marketSession?: { regular: boolean; summary: string };
  approvalUrl?: string;
  message?: string;
}

export interface TradeStatus {
  intentId: string;
  status: string;
  signature?: string;
  message?: string;
}

export interface TradeRequest {
  assetId: string;
  side: 'buy' | 'sell';
  amountUsd?: number;
  amountShares?: number;
  /** At most 50, Oren's cap for prepared trades. */
  slippageBps?: number;
}

/** A quote the agent fetched: a proposal only, until the person sends it to their wallet. */
export interface AgentQuote {
  side: 'buy' | 'sell';
  assetId: string;
  ticker: string;
  /** USDC in for a buy, shares in for a sell. */
  inputAmount: number;
  /** Shares out for a buy, USDC out for a sell. */
  outputAmount: number;
  estimatedPriceUsd: number;
  amountUsd: number;
  priceImpactPercent: number;
  slippageBps: number;
  marketSession?: { regular: boolean; summary: string };
}

/** What Oren's agent streams for one turn. */
export type AgentEvent =
  | { type: 'turn_started'; threadId: string }
  | { type: 'assistant_delta'; delta: string }
  | { type: 'assistant_reset' }
  | { type: 'tool_started'; callId: string; toolName: string }
  | { type: 'tool_completed'; callId: string; toolName: string; artifact?: { type: string; data: unknown } }
  | { type: 'tool_failed'; callId: string; toolName: string; error: string }
  | { type: 'turn_completed'; threadId: string; message: { content: string } }
  | { type: 'turn_failed'; error: { message: string } };

export interface AgentRequest {
  message: string;
  threadId?: string;
  signal?: AbortSignal;
}

/** What the app needs from Oren. The terminal never signs: trades come back with a review link. */
export interface Oren {
  portfolio(): Promise<Portfolio>;
  search(query: string): Promise<StockHit[]>;
  stock(assetId: string): Promise<StockDetail>;
  chart(assetId: string, range: ChartRange): Promise<Point[]>;
  analysis(assetId: string): Promise<Analysis | null>;
  prepareTrade(request: TradeRequest): Promise<PreparedTrade>;
  tradeStatus(intentId: string): Promise<TradeStatus>;
  /** Asks Oren's agent, calling `onEvent` as the answer streams in. */
  ask(request: AgentRequest, onEvent: (event: AgentEvent) => void): Promise<void>;
}

export class ToolError extends Error {}

/** The saved sign-in no longer works: the person has to connect again. */
export class SessionEndedError extends Error {
  constructor() {
    super('Your Oren session ended. Connect again to continue.');
  }
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_ORIGIN}/api${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Oren returned ${response.status} for ${path}`);
  return (await response.json()) as T;
}

/**
 * Reads a server-sent event stream: one JSON event per block of `data:` lines. Takes CRLF, CR or
 * LF line ends and a last block without a blank line after it; skips a block that isn't JSON.
 */
export async function readEvents(body: AsyncIterable<Uint8Array>, onEvent: (event: AgentEvent) => void) {
  const decoder = new TextDecoder();
  let buffer = '';
  const emit = (block: string) => {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data) return;
    let event: AgentEvent;
    try {
      event = JSON.parse(data) as AgentEvent;
    } catch {
      return;
    }
    onEvent(event);
  };
  const drain = (final: boolean) => {
    // A lone CR at the end may be the first half of a CRLF still on its way.
    const ready = final ? buffer : buffer.replace(/\r$/, '');
    const rest = buffer.slice(ready.length);
    const blocks = ready.replace(/\r\n?/g, '\n').split('\n\n');
    buffer = (final ? '' : blocks.pop() ?? '') + rest;
    for (const block of blocks) emit(block);
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    drain(false);
  }
  buffer += decoder.decode();
  drain(true);
}

/** Streams one agent turn, refreshing the sign-in once if the access token ran out. */
async function askAgent({ message, threadId, signal }: AgentRequest, onEvent: (event: AgentEvent) => void) {
  const session = sessionAuth();
  const send = (token: string | undefined) =>
    fetch(AGENT_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token ?? ''}`,
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({ message, ...(threadId ? { threadId } : {}) }),
      signal,
    });
  const token = session.current();
  if (!token) throw new SessionEndedError();
  let response = await send(token);
  if (response.status === 401) {
    await response.body?.cancel();
    try {
      await refreshSession(token);
    } catch (error) {
      if (error instanceof SignInRequiredError || error instanceof UnauthorizedError) throw new SessionEndedError();
      throw error;
    }
    response = await send(session.current());
    if (response.status === 401) throw new SessionEndedError();
  }
  // Sign-ins from before the agent permission existed need a fresh one.
  if (response.status === 403) {
    await response.body?.cancel();
    throw new SessionEndedError();
  }
  if (response.status === 429) throw new Error("You've reached today's limit for the agent. Try again later.");
  if (!response.ok || !response.body) {
    const detail = (await response.json().catch(() => undefined)) as { message?: unknown } | undefined;
    throw new Error(typeof detail?.message === 'string' ? detail.message : `Oren's agent returned ${response.status}.`);
  }
  await readEvents(response.body, onEvent);
}

/** Market data from Oren's public API; the portfolio and trades over Oren's MCP server. */
export function createOren(): Oren {
  let connecting: Promise<Client> | undefined;
  const client = () =>
    (connecting ??= (async () => {
      const mcp = new Client({ name: 'oren-terminal', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), { authProvider: sessionAuth() });
      await mcp.connect(transport);
      return mcp;
    })().catch((error: unknown) => {
      connecting = undefined;
      throw error;
    }));

  async function tool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    let result: Awaited<ReturnType<Client['callTool']>>;
    try {
      result = await (await client()).callTool({ name, arguments: args });
    } catch (error) {
      if (
        error instanceof UnauthorizedError ||
        error instanceof SignInRequiredError ||
        (error instanceof SdkHttpError && error.code === SdkErrorCode.ClientHttpAuthentication)
      ) {
        connecting = undefined;
        throw new SessionEndedError();
      }
      throw error;
    }
    const text = (result.content as { type: string; text?: string }[] | undefined)
      ?.filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    if (result.isError) throw new ToolError(text || `${name} failed.`);
    return JSON.parse(text ?? 'null') as T;
  }

  return {
    portfolio: () => tool<Portfolio>('get_portfolio', {}),
    search: (query) => getJson<StockHit[]>(`/stocks/search?q=${encodeURIComponent(query)}`),
    stock: (assetId) => getJson<StockDetail>(`/stocks/${encodeURIComponent(assetId)}`),
    chart: async (assetId, range) => {
      const series = await getJson<{ candles: { timestamp: string; close: number }[] }>(
        `/stocks/${encodeURIComponent(assetId)}/chart?range=${range}`,
      );
      return series.candles
        .map((candle) => ({ t: Date.parse(candle.timestamp), c: candle.close }))
        .filter((point) => Number.isFinite(point.c) && Number.isFinite(point.t));
    },
    analysis: (assetId) =>
      getJson<Analysis>(`/stocks/${encodeURIComponent(assetId)}/analysis`).catch(() => null),
    prepareTrade: ({ assetId, side, amountUsd, amountShares, slippageBps }) =>
      tool<PreparedTrade>('prepare_trade', {
        assetId,
        side,
        ...(side === 'buy' ? { amountUsd } : { amountShares }),
        ...(slippageBps ? { slippageBps } : {}),
      }),
    tradeStatus: (intentId) => tool<TradeStatus>('trade_status', { intentId }),
    ask: askAgent,
  };
}
