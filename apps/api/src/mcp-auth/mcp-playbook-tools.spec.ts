import { NotFoundException } from '@nestjs/common';
import type { McpServer } from '@modelcontextprotocol/server';
import { parseLimits } from '../strategies/limits';
import type { StartPaperRunInput } from '../strategies/paper-run-starter';
import { registerMcpTools, type McpResourceDeps } from './mcp-resource';
import type { McpPlaybooks } from './tools/playbooks/playbook-access';

type Result = { content: { text: string }[]; isError?: boolean };
type Handler = (input: Record<string, unknown>) => Promise<Result>;

const OWNER = 'did:privy:owner';
const AGENT_ID = '00000000-0000-4000-8000-000000000001';
const VERSION_ID = '00000000-0000-4000-8000-000000000002';

function playbooks(overrides: Partial<McpPlaybooks> = {}): McpPlaybooks {
  return {
    enabledFor: (userId) => userId === OWNER,
    versions: {} as McpPlaybooks['versions'],
    runs: {} as McpPlaybooks['runs'],
    starter: { start: jest.fn() },
    drafts: {} as McpPlaybooks['drafts'],
    tests: {} as McpPlaybooks['tests'],
    testRecords: {} as McpPlaybooks['testRecords'],
    watch: {} as McpPlaybooks['watch'],
    ...overrides,
  };
}

/** The tools one connection gets, registered on a fake server. */
function toolsFor(
  scopes: string[],
  pb: McpPlaybooks | undefined,
  userId = OWNER,
) {
  const tools = new Map<
    string,
    { config: { annotations?: Record<string, unknown> }; handler: Handler }
  >();
  const server = {
    registerTool: (
      name: string,
      config: { annotations?: Record<string, unknown> },
      handler: Handler,
    ) => tools.set(name, { config, handler }),
  } as unknown as McpServer;
  registerMcpTools(
    server,
    {
      playbooks: pb,
      market: {},
      delegatedSides: { buy: true, sell: true },
      gate: {},
    } as unknown as McpResourceDeps,
    {
      requestId: 'req-1',
      connection: {
        grantId: 'grant-1',
        clientId: 'client-1',
        userId,
        walletId: 'wallet-1',
        wallet: 'solana-wallet',
        scopes: scopes.join(' '),
        createdAt: new Date(),
        tokenScopes: new Set(scopes),
      },
    },
  );
  return tools;
}

const call = async (
  tools: ReturnType<typeof toolsFor>,
  name: string,
  input: Record<string, unknown>,
) => {
  const tool = tools.get(name);
  if (!tool) throw new Error(`${name} is not registered`);
  return tool.handler(input);
};

describe('MCP playbook and agent tools', () => {
  it('offers playbook writes only with the prepare scope, and nothing to users strategies are off for', () => {
    const readOnly = [...toolsFor(['oren.read'], playbooks()).keys()];
    expect(readOnly).toEqual(
      expect.arrayContaining(['list_playbooks', 'list_agents', 'get_agent']),
    );
    expect(readOnly).not.toContain('create_agent');
    expect(readOnly).not.toContain('create_playbook');

    const full = [
      ...toolsFor(['oren.read', 'oren.trade.prepare'], playbooks()).keys(),
    ];
    expect(full).toEqual(
      expect.arrayContaining([
        'create_playbook',
        'create_agent',
        'update_agent',
        'pause_agent',
        'end_agent',
      ]),
    );

    const stranger = [
      ...toolsFor(
        ['oren.read', 'oren.trade.prepare'],
        playbooks(),
        'did:privy:stranger',
      ).keys(),
    ];
    expect(stranger.some((n) => /playbook|agent/.test(n))).toBe(false);
  });

  it("reads only the connection's own agent and returns a refusal as a tool error", async () => {
    const getRun = jest
      .fn()
      .mockRejectedValue(new NotFoundException('run not found'));
    const tools = toolsFor(
      ['oren.read'],
      playbooks({ runs: { getRun } as unknown as McpPlaybooks['runs'] }),
    );
    const result = await call(tools, 'get_agent', { agentId: AGENT_ID });
    expect(getRun).toHaveBeenCalledWith(AGENT_ID, OWNER);
    expect(result).toEqual({
      content: [{ type: 'text', text: 'run not found' }],
      isError: true,
    });
  });

  it('hides an unexpected failure behind a generic message', async () => {
    const listRuns = jest
      .fn()
      .mockRejectedValue(new Error('connection to 10.0.0.4 refused'));
    const tools = toolsFor(
      ['oren.read'],
      playbooks({ runs: { listRuns } as unknown as McpPlaybooks['runs'] }),
    );
    const result = await call(tools, 'list_agents', {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).not.toMatch(/10\.0\.0\.4/);
  });

  it('starts an agent with partial limits filled from the defaults for its stocks', async () => {
    const start = jest.fn((_owner: string, input: StartPaperRunInput) =>
      Promise.resolve({
        id: AGENT_ID,
        name: null,
        assets: input.assets,
        params: {},
        limits: parseLimits(input.limits, input.assets),
      }),
    );
    const tools = toolsFor(
      ['oren.read', 'oren.trade.prepare'],
      playbooks({
        starter: { start } as unknown as McpPlaybooks['starter'],
      }),
    );
    const result = await call(tools, 'create_agent', {
      versionId: VERSION_ID,
      assets: ['qqq', 'spy'],
      limits: { maxOrderUsd: 500 },
    });
    expect(result.isError).toBeUndefined();
    const [owner, input] = start.mock.calls[0];
    expect(owner).toBe(OWNER);
    expect(input.assets).toEqual(['QQQ', 'SPY']);
    // The store parses limits as a whole document; a partial one is refused.
    const limits = parseLimits(input.limits, ['QQQ', 'SPY']);
    expect(limits.maxOrderUsd).toBe(500);
    expect([...limits.allowedAssets].sort()).toEqual(['QQQ', 'SPY']);
  });

  it('merges a change onto the locked agent, not an earlier read of it', async () => {
    const run = {
      id: AGENT_ID,
      name: null,
      params: { lookback: 200, check: 'monthly' },
      limits: parseLimits(
        {
          version: 1,
          allowedAssets: ['QQQ'],
          maxPositionPct: 100,
          maxOrderUsd: 1000,
          maxDrawdownPct: 30,
          maxDailyLossPct: null,
          maxCostPctPerYear: 1,
          maxRoundTripBps: 100,
        },
        ['QQQ'],
      ),
      status: 'running',
      holdReasons: [],
    };
    // The Watcher raised maxOrderUsd to 2000 after an earlier read: the merge
    // must start from the locked row, not from that stale read.
    const stale = { ...run, limits: { ...run.limits, maxOrderUsd: 500 } };
    const written: { params?: unknown; limits?: unknown } = {};
    const write = {
      params: jest.fn((r: typeof run, given: Record<string, unknown>) => {
        written.params = given;
        return Promise.resolve({ ...r, params: { ...r.params, ...given } });
      }),
      limits: jest.fn((r: typeof run, given: unknown) => {
        written.limits = given;
        return Promise.resolve(r);
      }),
    };
    const runs = {
      getRun: jest.fn().mockResolvedValue(stale),
      changeLocked: jest.fn(
        (
          _id: string,
          _owner: string,
          fn: (tx: unknown, r: typeof run, w: typeof write) => Promise<unknown>,
        ) =>
          fn(
            {},
            { ...run, limits: { ...run.limits, maxOrderUsd: 2000 } },
            write,
          ),
      ),
      rename: jest.fn(),
    };
    const tools = toolsFor(
      ['oren.read', 'oren.trade.prepare'],
      playbooks({ runs: runs as unknown as McpPlaybooks['runs'] }),
    );
    await call(tools, 'update_agent', {
      agentId: AGENT_ID,
      params: { lookback: 150 },
      limits: { maxDrawdownPct: 20 },
    });
    expect(runs.changeLocked).toHaveBeenCalledTimes(1);
    expect(runs.changeLocked.mock.calls[0].slice(0, 2)).toEqual([
      AGENT_ID,
      OWNER,
    ]);
    expect(written.params).toEqual({ lookback: 150 });
    expect(parseLimits(written.limits, ['QQQ'])).toMatchObject({
      maxDrawdownPct: 20,
      maxOrderUsd: 2000,
    });
    expect(runs.rename).not.toHaveBeenCalled();
  });
});
