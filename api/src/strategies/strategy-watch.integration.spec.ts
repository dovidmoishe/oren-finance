import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConflictException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import type { ChatModel, ModelRequest } from '../agent-loop/types';
import type { AgentModelEntry } from '../agent/models/catalog';
import type { ChatModelSource } from '../agent/models/agent-models.service';
import * as schema from '../database/schema';
import { StrategySandbox } from './sandbox';
import { StrategyFindingsService } from './strategy-findings.service';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';
import { StrategyWatchStore } from './strategy-watch.store';
import { StrategyWatcher, watchDay } from './strategy-watcher';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };
// Thursday 2026-12-10, 17:00 in New York.
const NOW = new Date('2026-12-10T22:00:00Z');

/** A model that answers review_run with the given arguments and records what it was asked. */
/** The user's pick from the chat model picker: each owner resolves to the model saved for them. */
function pickedModels(byOwner: Record<string, ChatModel>) {
  const resolvedFor: string[] = [];
  const source: ChatModelSource = {
    maxMessageUsd: 1,
    resolve(userId) {
      resolvedFor.push(userId ?? '');
      return Promise.resolve({ id: userId } as unknown as AgentModelEntry); // only chatModel reads it back
    },
    chatModel(entry) {
      return byOwner[entry.id as unknown as string] ?? null; // the fake entry carries the owner id
    },
  };
  return { source, resolvedFor };
}

function fakeModel(answer: Record<string, unknown>, id = 'fake/watch') {
  const requests: ModelRequest[] = [];
  const model: ChatModel = {
    id,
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
      '0057_agent_names.sql',
      '0064_strategy_run_jobs.sql',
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
    watch = new StrategyWatchStore(db);
    findings = new StrategyFindingsService(runs, watch);
  });

  afterAll(async () => {
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  async function startRun(ownerId = 'alice') {
    const v = await versions.ensureBuiltin('market-switch');
    if (v.status === 'draft')
      await versions.recordGates(v.id, {
        hash: v.sha256,
        passed: true,
        gates: [],
        warnings: [],
      } as unknown as GateReport);
    const run = await runs.startRun({
      ownerId,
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
    const watcher = new StrategyWatcher(
      watch,
      runs,
      versions,
      pickedModels({ alice: model }).source,
    );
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

  /** A run with an open drawdown finding proposing a 60% position limit. */
  async function proposedRun(ownerId = 'alice') {
    const runId = await startRun(ownerId);
    const { model } = fakeModel({
      note: 'Down 16% from its peak.',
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
    await markDown(runId, 8_400);
    await new StrategyWatcher(
      watch,
      runs,
      versions,
      pickedModels({ [ownerId]: model }).source,
    ).watch(runId, NOW);
    const [f] = await watch.open(runId);
    return { runId, finding: f };
  }

  it('applies only the proposed limit and keeps what the user changed since', async () => {
    const { runId, finding } = await proposedRun();
    const before = (await runs.getRun(runId, 'alice')).limits;
    await runs.setLimits(runId, 'alice', { ...before, maxOrderUsd: 123 });
    await findings.apply(runId, finding.id, 'alice');
    const after = (await runs.getRun(runId, 'alice')).limits;
    expect(after.maxPositionPct).toBe(60);
    expect(after.maxOrderUsd).toBe(123);
  });

  it('refuses a proposal whose limit the user has changed since, and leaves the run alone', async () => {
    const { runId, finding } = await proposedRun();
    const before = (await runs.getRun(runId, 'alice')).limits;
    await runs.setLimits(runId, 'alice', { ...before, maxPositionPct: 50 });
    await expect(findings.apply(runId, finding.id, 'alice')).rejects.toThrow(
      /changed since/,
    );
    expect((await runs.getRun(runId, 'alice')).limits.maxPositionPct).toBe(50);
    expect((await watch.open(runId)).map((f) => f.status)).toEqual(['open']);
  });

  it('changes nothing when the finding was dismissed first, even when both race', async () => {
    const { runId, finding } = await proposedRun();
    const before = (await runs.getRun(runId, 'alice')).limits.maxPositionPct;
    const results = await Promise.allSettled([
      findings.dismiss(runId, finding.id, 'alice'),
      findings.apply(runId, finding.id, 'alice'),
    ]);
    const applied = results[1].status === 'fulfilled';
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const limit = (await runs.getRun(runId, 'alice')).limits.maxPositionPct;
    expect(limit).toBe(applied ? 60 : before);
    const [row] =
      await client`select status from strategy_findings where id = ${finding.id}`;
    expect(row.status).toBe(applied ? 'applied' : 'dismissed');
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
    const watcher = new StrategyWatcher(
      watch,
      runs,
      versions,
      pickedModels({ alice: model }).source,
    );
    await markDown(runId, 8_400);
    await watcher.watch(runId, NOW);
    expect(requests).toHaveLength(2);
    const [f] = await watch.open(runId);
    expect(f.noteModel).toBe('template');
    expect(f.proposal).toBeNull();
  });

  it("writes each user's note with the model that user picked in chat", async () => {
    const answer = {
      note: 'Down 16% from its peak.',
      params: null,
      limits: null,
      reason: null,
    };
    const opus = fakeModel(answer, 'cencori/claude-opus-5-5');
    const fast = fakeModel(answer, 'cencori/gpt-5-mini');
    const picked = pickedModels({ alice: opus.model, bob: fast.model });
    const watcher = new StrategyWatcher(watch, runs, versions, picked.source);
    const aliceRun = await startRun('alice');
    const bobRun = await startRun('bob');
    await markDown(aliceRun, 8_400);
    await markDown(bobRun, 8_400);
    await watcher.watch(aliceRun, NOW);
    await watcher.watch(bobRun, NOW);
    expect(picked.resolvedFor).toEqual(['alice', 'bob']);
    expect((await watch.open(aliceRun))[0].noteModel).toBe(
      'cencori/claude-opus-5-5',
    );
    expect((await watch.open(bobRun))[0].noteModel).toBe('cencori/gpt-5-mini');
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
