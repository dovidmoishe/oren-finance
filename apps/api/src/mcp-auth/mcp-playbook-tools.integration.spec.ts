import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import * as schema from '../database/schema';
import { StrategySandbox } from '../strategies/sandbox';
import { StrategyRunStore } from '../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../strategies/strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';
import { registerMcpTools, type McpResourceDeps } from './mcp-resource';
import type { McpPlaybooks } from './tools/playbooks/playbook-access';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };

type Result = { content: { text: string }[]; isError?: boolean };
type Handler = (input: Record<string, unknown>) => Promise<Result>;

/**
 * The agent tools over the real strategy stores on PostgreSQL: ownership and
 * the locked update are enforced by the stores, not by the test.
 */
(url ? describe : describe.skip)(
  'MCP agent tools on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let sandbox: StrategySandbox;
    let runs: StrategyRunStore;
    let versions: StrategyVersionStore;
    const namespace = 'mcp_agents_' + randomUUID().replaceAll('-', '');

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
      });
      for (const file of [
        '0043_strategy_templates.sql',
        '0055_strategy_watch.sql',
        '0057_agent_names.sql',
      ])
        await client.unsafe(
          readFileSync(
            resolve(__dirname, '../../lib/db/migrations', file),
            'utf8',
          ).replaceAll('--> statement-breakpoint', ''),
        );
      sandbox = await StrategySandbox.create();
      const db = drizzle(client, { schema });
      versions = new StrategyVersionStore(
        db,
        sandbox,
        await testStrategySecrets(db),
      );
      runs = new StrategyRunStore(db, versions);
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    /** The tools one user's connection gets, registered on a fake MCP server. */
    function toolsFor(userId: string) {
      const tools = new Map<string, Handler>();
      const server = {
        registerTool: (name: string, _config: unknown, handler: Handler) =>
          tools.set(name, handler),
      } as unknown as McpServer;
      // Only the stores these tools touch are real; the rest are never reached.
      const playbooks = {
        enabledFor: () => true,
        versions,
        runs,
      } as unknown as McpPlaybooks;
      const scopes = ['oren.read', 'oren.trade.prepare'];
      registerMcpTools(server, { playbooks } as unknown as McpResourceDeps, {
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
      });
      return (name: string, input: Record<string, unknown>) =>
        tools.get(name)!(input);
    }

    async function startAgent(ownerId: string) {
      const v = await versions.ensureBuiltin('market-switch');
      if (v.status === 'draft')
        await versions.recordGates(v.id, {
          hash: v.sha256,
          passed: true,
          gates: [],
          warnings: [],
        } as unknown as GateReport);
      return runs.startRun({
        ownerId,
        versionId: v.id,
        mode: 'paper',
        assets: ['QQQ'],
        refs: REFS,
        name: 'Steady QQQ',
      });
    }

    it("treats another user's agent as not found and leaves it unchanged", async () => {
      const agent = await startAgent('alice');
      const bob = toolsFor('bob');
      for (const [tool, input] of [
        ['get_agent', { agentId: agent.id }],
        ['update_agent', { agentId: agent.id, name: 'Mine now' }],
        ['pause_agent', { agentId: agent.id, action: 'pause' }],
        ['end_agent', { agentId: agent.id }],
      ] as const) {
        const result = await bob(tool, input);
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toMatch(/not found/);
      }
      const after = await runs.getRun(agent.id, 'alice');
      expect(after).toMatchObject({ name: 'Steady QQQ', endedAt: null });
      expect(after.holds).toEqual(agent.holds);
    });

    it('commits params, limits and name together, or none of them', async () => {
      const agent = await startAgent('carol');
      const carol = toolsFor('carol');

      const refused = await carol('update_agent', {
        agentId: agent.id,
        params: { average_days: 150 },
        name: 'Slower switch',
        limits: { maxDrawdownPct: 95 },
      });
      expect(refused.isError).toBe(true);
      const unchanged = await runs.getRun(agent.id, 'carol');
      expect(unchanged.params).toEqual(agent.params);
      expect(unchanged.name).toBe('Steady QQQ');

      await carol('update_agent', {
        agentId: agent.id,
        limits: { maxDailyLossPct: 5 },
      });
      const changed = await carol('update_agent', {
        agentId: agent.id,
        params: { average_days: 150 },
        name: 'Slower switch',
        limits: { maxDailyLossPct: null, maxDrawdownPct: 20 },
      });
      expect(changed.isError).toBeUndefined();
      const after = await runs.getRun(agent.id, 'carol');
      expect(after.params.average_days).toBe(150);
      expect(after.name).toBe('Slower switch');
      expect(after.limits).toMatchObject({
        maxDailyLossPct: null,
        maxDrawdownPct: 20,
        maxOrderUsd: agent.limits.maxOrderUsd,
      });
    });
  },
);
