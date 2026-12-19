import { MCP_TOOLS } from '../mcp-auth/tools';
import {
  jsonError,
  jsonResult,
  textError,
  type McpConnection,
  type McpResourceDeps,
  type McpTool,
} from '../mcp-auth/tools/mcp-tool';
import { CONFIRM_FIRST, telegramTradeTools } from './telegram-trade.tools';

// The MCP SDK and Privy are ESM-only; nothing here starts a server.
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

function connection(scopes: string): McpConnection {
  return {
    grantId: 'telegram_1',
    clientId: 'oren-telegram',
    userId: 'ivy',
    walletId: 'w',
    wallet: 'wallet-ivy',
    scopes,
    createdAt: new Date(),
    tokenScopes: new Set(scopes.split(' ')),
  };
}

const EXECUTE = 'oren.read oren.trade.prepare oren.trade.execute';
const deps = {
  gate: {},
  delegatedSides: { buy: true, sell: true },
  grants: { latestDelegation: () => Promise.resolve(undefined) },
} as unknown as McpResourceDeps;

/** MCP tools that answer from `answers` and record what they were called with. */
function fakeMcpTools(answers: Record<string, ReturnType<typeof jsonResult>>) {
  const calls: [string, unknown][] = [];
  const tools: McpTool[] = [
    'prepare_trade',
    'execute_trade',
    'trade_status',
  ].map((name) => ({
    name,
    available: () => true,
    register: () => undefined,
    call: (_deps, input) => {
      calls.push([name, input]);
      return Promise.resolve(answers[name] ?? textError('unexpected'));
    },
  }));
  return { tools, calls };
}

describe('telegramTradeTools', () => {
  // Catches the chat offering in-chat signing without the execute consent,
  // or while the server has no signer gate.
  it('offers executeTrade only to a connection allowed to sign on a server that can', () => {
    const names = (scopes: string, gate: unknown) =>
      telegramTradeTools(
        { ...deps, gate } as McpResourceDeps,
        connection(scopes),
        MCP_TOOLS,
      ).map((tool) => tool.name);
    expect(names('oren.read oren.trade.prepare', {})).toEqual([
      'prepareTrade',
      'getTradeStatus',
    ]);
    expect(names(EXECUTE, undefined)).toEqual([
      'prepareTrade',
      'getTradeStatus',
    ]);
    expect(names(EXECUTE, {})).toEqual([
      'prepareTrade',
      'executeTrade',
      'getTradeStatus',
    ]);
  });

  // Catches a trade placed in the same reply that quoted it (before the user
  // saw the terms), a repeated call placing it twice, and model nulls
  // reaching MCP's input schema.
  it('places only a trade prepared in an earlier reply, once per intent', async () => {
    const { tools, calls } = fakeMcpTools({
      prepare_trade: jsonResult({ intentId: 'new-intent', mode: 'delegated' }),
      execute_trade: jsonResult({ status: 'confirmed' }),
    });
    const [prepare, execute] = telegramTradeTools(
      deps,
      connection(EXECUTE),
      tools,
    );

    await prepare.execute(
      { assetId: 'qqq', side: 'buy', amountUsd: 5, amountShares: null },
      {},
    );
    expect(
      (await execute.execute({ intentId: 'new-intent' }, {})).output,
    ).toEqual({ error: true, message: CONFIRM_FIRST });
    expect(
      (await execute.execute({ intentId: 'earlier-intent' }, {})).output,
    ).toEqual({ status: 'confirmed' });

    expect(calls).toEqual([
      ['prepare_trade', { assetId: 'qqq', side: 'buy', amountUsd: 5 }],
      [
        'execute_trade',
        {
          intentId: 'earlier-intent',
          idempotencyKey: 'telegram_earlier-intent',
        },
      ],
    ]);
  });

  // Catches chat trades always asking MCP's 50 bp default, which sends every
  // trade to approval in Oren when the signing grant caps slippage lower, and
  // the model raising the slippage itself.
  it("prepares within the active grant's slippage, never the model's", async () => {
    const prepared = async (
      grant: { status: string; maxSlippageBps: number } | undefined,
      scopes = EXECUTE,
    ) => {
      const { tools, calls } = fakeMcpTools({
        prepare_trade: jsonResult({ intentId: 'i-1', mode: 'delegated' }),
      });
      const [prepare] = telegramTradeTools(
        {
          ...deps,
          grants: { latestDelegation: () => Promise.resolve(grant) },
        } as unknown as McpResourceDeps,
        connection(scopes),
        tools,
      );
      await prepare.execute(
        { assetId: 'qqq', side: 'buy', amountUsd: 5, slippageBps: 50 },
        {},
      );
      return (calls[0][1] as { slippageBps?: number }).slippageBps;
    };
    expect(await prepared({ status: 'active', maxSlippageBps: 30 })).toBe(30);
    expect(
      await prepared({ status: 'active', maxSlippageBps: 100 }),
    ).toBeUndefined();
    expect(
      await prepared({ status: 'revoked', maxSlippageBps: 30 }),
    ).toBeUndefined();
    expect(
      await prepared(
        { status: 'active', maxSlippageBps: 30 },
        'oren.read oren.trade.prepare',
      ),
    ).toBeUndefined();
  });

  // Catches an MCP refusal reaching the model as if the trade went through.
  it('marks MCP errors as errors, in JSON or plain text', async () => {
    const { tools } = fakeMcpTools({
      execute_trade: jsonError({
        status: 'quote_changed',
        message: 'Re-quote.',
      }),
      trade_status: textError('Intent unavailable.'),
    });
    const [, execute, status] = telegramTradeTools(
      deps,
      connection(EXECUTE),
      tools,
    );
    expect((await execute.execute({ intentId: 'i-1' }, {})).output).toEqual({
      error: true,
      status: 'quote_changed',
      message: 'Re-quote.',
    });
    expect((await status.execute({ intentId: 'i-1' }, {})).output).toEqual({
      error: true,
      message: 'Intent unavailable.',
    });
  });

  // Catches the chat path skipping MCP's input limits, such as the per-trade cap.
  it("parses input with the MCP tool's own schema before anything runs", async () => {
    const getQuote = jest.fn();
    const [prepare] = telegramTradeTools(
      { ...deps, execution: { getQuote } } as unknown as McpResourceDeps,
      connection(EXECUTE),
      MCP_TOOLS,
    );
    const { output } = await prepare.execute(
      { assetId: 'qqq', side: 'buy', amountUsd: 1e9, amountShares: null },
      {},
    );
    expect(output).toMatchObject({ error: true });
    expect(getQuote).not.toHaveBeenCalled();
  });
});
