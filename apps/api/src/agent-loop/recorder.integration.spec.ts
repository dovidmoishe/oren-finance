import { AuthorHistoryRepository } from '../strategies/secrets/author-history.repository';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { z } from 'zod';
import * as schema from '../database/schema';
import { recordedRun, PostgresRunSink } from './recorder';
import { defineTool } from './tools';
import type { ChatModel, ToolCall } from './types';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;

(url ? describe : describe.skip)('agent runs on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  const namespace = 'agent_test_' + randomUUID().replaceAll('-', '');

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
      throw new Error('Use a disposable local database');
    admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe('create schema ' + namespace);
    client = postgres(url!, {
      connection: { search_path: namespace },
      onnotice: () => {},
    });
    await client.unsafe(
      readFileSync(
        resolve(__dirname, '../../lib/db/migrations/0044_agent_runs.sql'),
        'utf8',
      ).replaceAll('--> statement-breakpoint', ''),
    );
  });

  afterAll(async () => {
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  it('keeps the run, each turn and the transcript', async () => {
    const calls: ToolCall[][] = [
      [{ id: 'c1', name: 'echo', arguments: '{"text":"hi"}' }],
    ];
    let i = 0;
    const model: ChatModel = {
      id: 'test/db',
      model: 'db',
      parallelToolCalls: true,
      turn: () => {
        const toolCalls = calls[i++];
        return Promise.resolve({
          message: {
            role: 'assistant',
            content: toolCalls ? '' : 'done',
            ...(toolCalls ? { toolCalls } : {}),
          },
          finishReason: toolCalls ? 'tool_calls' : 'stop',
          usage: {
            inputTokens: 10,
            outputTokens: 2,
            cachedInputTokens: 0,
            reasoningTokens: 0,
            costUsd: 0.001,
          },
          servedModel: 'db-2026-01-01',
          requestId: 'r',
          retries: 0,
          ms: 1,
        });
      },
    };
    const echo = defineTool({
      name: 'echo',
      description: 'e',
      input: z.object({ text: z.string() }),
      run: ({ text }) => text,
    });
    const sink = new PostgresRunSink(drizzle(client, { schema }));
    const r = await recordedRun(
      sink,
      { kind: 'test', ownerId: 'alice', promptVersion: 'p1', meta: { a: 1 } },
      { model, system: 's', prompt: 'say hi', tools: [echo] },
    );
    const [run] = await client`select * from agent_runs where id = ${r.runId}`;
    expect(run).toMatchObject({
      kind: 'test',
      owner_id: 'alice',
      model: 'test/db',
      prompt_version: 'p1',
      status: 'done',
      stop_reason: 'end_turn',
      ok: true,
      turns: 2,
      tool_calls: 1,
      meta: { a: 1 },
    });
    expect((run.messages as unknown[]).length).toBe(4);
    const turns =
      await client`select turn, served_model from agent_turns where run_id = ${r.runId} order by turn`;
    expect(
      turns.map((t) => [t.turn as number, t.served_model as string]),
    ).toEqual([
      [1, 'db-2026-01-01'],
      [2, 'db-2026-01-01'],
    ]);
    await expect(
      client`update agent_runs set status = 'done', ended_at = null where id = ${r.runId}`,
    ).rejects.toThrow(/check/);
  });

  it('removes historical private author text and tool inputs while retaining costs and unrelated runs', async () => {
    const repo = new AuthorHistoryRepository(drizzle(client, { schema }));
    const marker = 'historical-private-marker';
    for (const kind of ['strategy_author', 'other_test']) {
      await client`insert into agent_runs(id,kind,owner_id,model,status,stop_reason,ended_at,meta,output,messages,usage)
        values (${kind},${kind},'alice','fixture','done','output',now(),jsonb_build_object('thesis',${marker}::text),
          jsonb_build_object('source',${marker}::text), jsonb_build_array(${marker}::text),'{"costUsd":0.5}')`;
      await client`insert into agent_turns(run_id,turn,record) values (${kind},1,jsonb_build_object('text',${marker}::text,'tools',jsonb_build_array(${marker}::text),'ms',12))`;
    }
    expect(await repo.redactBatch(100, 30)).toBe(0);
    await client`update agent_runs set started_at=now()-interval '32 days',ended_at=now()-interval '31 days' where id='strategy_author'`;
    expect(await repo.redactBatch(100, 30)).toBe(1);
    expect(await repo.redactBatch()).toBe(0);
    const rows =
      await client`select * from agent_runs join agent_turns on id=run_id where id='strategy_author'`;
    expect(rows[0]).toMatchObject({
      usage: { costUsd: 0.5 },
      record: { ms: 12 },
    });
    expect(JSON.stringify(rows)).not.toContain(marker);
    expect(
      JSON.stringify(
        await client`select * from agent_runs where id='other_test'`,
      ),
    ).toContain(marker);
  });
});
