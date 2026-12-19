import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import { AgentRepository } from '../agent/agent.repository';
import * as schema from '../database/schema';
import { StrategySandbox } from './sandbox';
import { StrategyDebriefRepository } from './debrief.repository';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };

/** The chat tables as 0000_init and 0048 leave them, without the rest of the app. */
const CHAT_TABLES = `
  create type agent_message_role as enum ('user', 'assistant', 'tool', 'system');
  create table agent_threads (
    id uuid primary key default gen_random_uuid(),
    wallet_address text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create table agent_messages (
    id uuid primary key default gen_random_uuid(),
    thread_id uuid not null references agent_threads(id) on delete cascade,
    role agent_message_role not null,
    content text not null,
    tool_name text,
    tool_payload jsonb,
    model text,
    created_at timestamptz not null default now()
  );`;

(url ? describe : describe.skip)('agents on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let sandbox: StrategySandbox;
  let runs: StrategyRunStore;
  let versions: StrategyVersionStore;
  let chat: AgentRepository;
  let debrief: StrategyDebriefRepository;
  const namespace = 'agents_test_' + randomUUID().replaceAll('-', '');

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
      throw new Error('Use a disposable local database');
    admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe('create schema ' + namespace);
    client = postgres(url!, {
      connection: { search_path: namespace },
      onnotice: () => {},
    });
    await client.unsafe(CHAT_TABLES);
    for (const file of [
      '0043_strategy_templates.sql',
      '0055_strategy_watch.sql',
      '0057_agent_names.sql',
      '0058_agent_message_tags.sql',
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
    chat = new AgentRepository(db);
    debrief = new StrategyDebriefRepository(db);
  });

  afterAll(async () => {
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  async function startRun(ownerId = 'alice', name?: string) {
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
      refs: REFS,
      name,
    });
    return run.id;
  }

  const listed = async (ownerId: string, runId: string) =>
    (await runs.listRuns(ownerId)).find((r) => r.id === runId)!;

  it('names an agent at start, renames it and falls back to the strategy name', async () => {
    const runId = await startRun('alice', '  Steady   QQQ ');
    const first = await listed('alice', runId);
    expect(first.name).toBe('Steady QQQ');
    expect(first.strategyName).not.toBe('Steady QQQ');

    await runs.rename(runId, 'alice', 'Crash switch');
    expect((await listed('alice', runId)).name).toBe('Crash switch');

    await runs.rename(runId, 'alice', '   ');
    expect((await listed('alice', runId)).name).toBe(first.strategyName);

    await expect(runs.rename(runId, 'bob', 'Mine now')).rejects.toThrow(
      NotFoundException,
    );
    await expect(runs.rename(runId, 'alice', 'x'.repeat(41))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lists each agent with its latest action and the findings waiting on the user', async () => {
    const runId = await startRun('carol');
    const before = await listed('carol', runId);
    expect(before.openFindings).toBe(0);
    expect(before.latest).toEqual(expect.objectContaining({ type: 'created' }));
    expect(before.latest!.explanation).toMatch(/^Started a paper run/);

    await client`
      insert into strategy_findings (run_id, kind, status, facts, note, note_model)
      values (${runId}, 'idle_cash', 'open', '{}'::jsonb, 'Most of my money has sat in cash.', 'template'),
             (${runId}, 'drawdown_near', 'dismissed', '{}'::jsonb, 'Near my loss limit.', 'template')`;
    expect((await listed('carol', runId)).openFindings).toBe(1);
  });

  it('keeps the tagged agent on chat messages, under its current name', async () => {
    const runId = await startRun('dana', 'Night owl');
    const thread = await chat.createThread('wallet-dana');
    const tag = { id: runId, name: 'Night owl' };
    const asked = await chat.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: '@Night owl why cash?',
      agent: tag,
    });
    expect(asked.agent).toEqual(tag);
    await chat.insertMessage({
      threadId: thread.id,
      role: 'assistant',
      content: 'I moved to cash because QQQ closed below its average.',
      agent: tag,
    });
    await chat.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'Thanks',
    });

    await runs.rename(runId, 'dana', 'Owl');
    const history = await chat.listMessages(thread.id);
    expect(history.map((m) => m.agent?.name ?? null)).toEqual([
      'Owl',
      'Owl',
      null,
    ]);
  });

  // Catches a debrief query that leaks another owner's agents into an email,
  // or reports events from outside the brief's window.
  it("debriefs only the owner's agents, with events inside the window", async () => {
    const mine = await startRun('erin', 'Dip buyer');
    const theirs = await startRun('frank', 'Not yours');
    const since = new Date('2026-12-18T12:00:00Z');
    const until = new Date('2026-12-19T12:00:00Z');
    await client`update strategy_runs set created_at = ${'2026-12-01T00:00:00Z'}::timestamptz where id in (${mine}, ${theirs})`;
    await client`
      insert into strategy_events (run_id, at, type, payload, explanation) values
        (${mine}, ${'2026-12-18T11:59:59Z'}::timestamptz, 'fill', '{}'::jsonb, 'Bought before the window.'),
        (${mine}, ${'2026-12-18T15:00:00Z'}::timestamptz, 'skip', '{}'::jsonb, 'Skipped QQQ: the spread was above the cap.'),
        (${mine}, ${'2026-12-18T16:00:00Z'}::timestamptz, 'summary', '{}'::jsonb, 'Not a debrief line.'),
        (${mine}, ${until.toISOString()}::timestamptz, 'fill', '{}'::jsonb, 'Bought at the next brief.'),
        (${theirs}, ${'2026-12-18T15:00:00Z'}::timestamptz, 'fill', '{}'::jsonb, 'Frank bought QQQ.')`;

    // Gina's agent held all day: no event, only an unchanged decision row.
    const steady = await startRun('gina', 'Steady');
    await client`
      insert into strategy_decisions (run_id, at, version_id, params_revision, context_digest, targets, checks)
      select id, ${'2026-12-18T21:00:00Z'}::timestamptz, version_id, 1, 'digest', '{"QQQ":1}'::jsonb,
        '[{"id":"above","label":"QQQ above its 200-day average","value":650.99,"threshold":612.4,"pass":true}]'::jsonb
      from strategy_runs where id = ${steady}`;
    const held = await debrief.forOwner('gina', since, new Date());
    expect(held.agents[0].quiet).toBe(
      'Holding QQQ 100%. Met: QQQ above its 200-day average (650.99 vs 612.4).',
    );

    const result = await debrief.forOwner('erin', since, until);
    expect(result.agents.map((a) => a.name)).toEqual(['Dip buyer']);
    expect(result.agents[0].actions.map((a) => a.text)).toEqual([
      'Skipped QQQ: the spread was above the cap.',
    ]);
  });
});
