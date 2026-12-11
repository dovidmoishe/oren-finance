import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConflictException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import type { ChatModel, ModelRequest } from '../agent-loop/types';
import * as schema from '../database/schema';
import { StrategySandbox } from './sandbox';
import { StrategyFindingsService } from './strategy-findings.service';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { StrategyWatchStore } from './strategy-watch.store';
import { StrategyWatcher, watchDay } from './strategy-watcher';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };
// Thursday 2026-12-10, 17:00 in New York.
const NOW = new Date('2026-12-10T22:00:00Z');

/** A model that answers review_run with the given arguments and records what it was asked. */
function fakeModel(answer: Record<string, unknown>) {
  const requests: ModelRequest[] = [];
  const model: ChatModel = {
    id: 'fake/watch',
    model: 'watch',
    parallelToolCalls: false,
    turn(request) {
      requests.push(request);
      return Promise.resolve({
        message: {
          role: 'assistant',
          content: '',
          toolCalls: [
            {
              id: `c${requests.length}`,
              name: 'review_run',
              arguments: JSON.stringify(answer),
            },
          ],
        },
        finishReason: 'tool_calls',
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          costUsd: 0,
        },
        servedModel: 'watch',
        requestId: null,
      } as Awaited<ReturnType<ChatModel['turn']>>);
    },
  };
  return { model, requests };
}

(url ? describe : describe.skip)('the Watcher on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let sandbox: StrategySandbox;
  let runs: StrategyRunStore;
  let versions: StrategyVersionStore;
  let watch: StrategyWatchStore;
  let findings: StrategyFindingsService;
  const namespace = 'watch_test_' + randomUUID().replaceAll('-', '');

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
    ])
      await client.unsafe(
        readFileSync(
          resolve(__dirname, '../../lib/db/migrations', file),
          'utf8',
        ).replaceAll('--> statement-breakpoint', ''),
      );
    sandbox = await StrategySandbox.create();
    const db = drizzle(client, { schema });
    versions = new StrategyVersionStore(db, sandbox);
    runs = new StrategyRunStore(db, versions);
    watch = new StrategyWatchStore(db);
    findings = new StrategyFindingsService(runs, watch);
  });

  afterAll(async () => {
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  async function startRun() {
    const v = await versions.ensureBuiltin('market-switch');
    if (v.status === 'draft')
      await versions.recordGates(v.id, {
        hash: v.sha256,
        passed: true,
        gates: [],
        warnings: [],
      } as unknown as GateReport);
    const run = await runs.startRun({
      ownerId: 'alice',
      versionId: v.id,
      mode: 'paper',
      assets: ['QQQ'],
      params: { check: 'daily' },
      refs: REFS,
    });
    return run.id;
  }

  /** Puts the run 16% below its peak, against the default 20% drawdown limit. */
  async function markDown(runId: string, valueUsd: number) {
    await client`
      update strategy_runs
      set book = book || ${JSON.stringify({ peakUsd: 10_000, lastMarkUsd: valueUsd, previousCloseUsd: valueUsd })}::jsonb,
          limits = limits || '{"maxDrawdownPct": 20}'::jsonb
      where id = ${runId}`;
  }

  const kinds = async (runId: string) =>
    (await watch.open(runId)).map((f) => f.kind);

  it('watches only after the close on a trading day', () => {
    expect(watchDay(NOW)).toBe('2026-12-10');
    expect(watchDay(new Date('2026-12-10T20:00:00Z'))).toBeNull();
    // Saturday.
    expect(watchDay(new Date('2026-12-12T22:00:00Z'))).toBeNull();
  });

  it('raises one finding per cause, with its event, and resolves it when the cause clears', async () => {
    const runId = await startRun();
    const watcher = new StrategyWatcher(watch, runs, versions, null);
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    await watcher.watch(runId, NOW);
    const [f] = await watch.open(runId);
    expect(await kinds(runId)).toEqual(['drawdown_near']);
    expect(f.noteModel).toBe('template');
    expect(f.proposal).toBeNull();
    const events = await runs.events(runId, 'alice');
    expect(events.filter((e) => e.type === 'watch')).toHaveLength(1);

    await markDown(runId, 9_900);
    await watcher.watch(runId, NOW);
    expect(await kinds(runId)).toEqual([]);
    const [row] =
      await client`select status, closed_at from strategy_findings where id = ${f.id}`;
    expect(row.status).toBe('resolved');
    expect(row.closed_at).not.toBeNull();
  });

  it('keeps a dismissed finding quiet until its cause clears and returns', async () => {
    const runId = await startRun();
    const watcher = new StrategyWatcher(watch, runs, versions, null);
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    const [f] = await watch.open(runId);
    await findings.dismiss(runId, f.id, 'alice');
    await watcher.watch(runId, NOW);
    expect(await kinds(runId)).toEqual([]);
    await markDown(runId, 9_900);
    await watcher.watch(runId, NOW);
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    expect(await kinds(runId)).toEqual(['drawdown_near']);
  });

  it('stores the agent note and its change, and applies it once with a tap', async () => {
    const runId = await startRun();
    const { model, requests } = fakeModel({
      note: 'Down 16% from its peak. A smaller share in one asset would soften the next fall.',
      params: null,
      limits: {
        maxPositionPct: 60,
        maxOrderUsd: null,
        maxDrawdownPct: null,
        maxDailyLossPct: null,
        maxCostPctPerYear: null,
        maxRoundTripBps: null,
      },
      reason: 'Hold less in one asset.',
    });
    const watcher = new StrategyWatcher(watch, runs, versions, () => model);
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    expect(requests).toHaveLength(1);
    const [f] = await watch.open(runId);
    expect(f.noteModel).toBe('fake/watch');
    expect(f.proposal?.nextLimits?.maxPositionPct).toBe(60);
    // Nothing changes until the user applies it.
    expect((await runs.getRun(runId, 'alice')).limits.maxPositionPct).not.toBe(
      60,
    );

    await findings.apply(runId, f.id, 'alice');
    expect((await runs.getRun(runId, 'alice')).limits.maxPositionPct).toBe(60);
    await expect(findings.apply(runId, f.id, 'alice')).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(findings.dismiss(runId, f.id, 'alice')).rejects.toBeInstanceOf(
      ConflictException,
    );
    // Another user cannot see or touch it.
    await expect(findings.list(runId, 'mallory')).rejects.toThrow(/not found/);
  });

  it('drops a change that loosens a loss limit and keeps the template note', async () => {
    const runId = await startRun();
    const { model, requests } = fakeModel({
      note: 'Raise the limit so it keeps going.',
      params: null,
      limits: {
        maxPositionPct: null,
        maxOrderUsd: null,
        maxDrawdownPct: 40,
        maxDailyLossPct: null,
        maxCostPctPerYear: null,
        maxRoundTripBps: null,
      },
      reason: 'More room.',
    });
    const watcher = new StrategyWatcher(watch, runs, versions, () => model);
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    expect(requests).toHaveLength(2);
    const [f] = await watch.open(runId);
    expect(f.noteModel).toBe('template');
    expect(f.proposal).toBeNull();
  });

  it('lets only one worker claim a run per day', async () => {
    const runId = await startRun();
    const [a, b] = await Promise.all([
      watch.claimDue('2026-12-10', 100),
      watch.claimDue('2026-12-10', 100),
    ]);
    expect([...a, ...b].filter((id) => id === runId)).toHaveLength(1);
    await watch.finish(runId, '2026-12-10');
    expect(await watch.claimDue('2026-12-10', 100)).not.toContain(runId);
    expect(await watch.claimDue('2026-12-11', 100)).toContain(runId);
  });
});
