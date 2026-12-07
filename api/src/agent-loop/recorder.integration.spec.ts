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
        resolve(__dirname, '../../lib/db/migrations/0043_agent_runs.sql'),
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
});
