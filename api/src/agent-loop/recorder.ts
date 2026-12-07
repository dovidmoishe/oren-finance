import { appendFileSync } from 'node:fs';
import { transition } from '../common/state/transition';
import { agentRuns, agentTurns } from '../database/schema';
import { agentRunStates } from './run-states';
import type { Database } from '../database/database.provider';
import { query, type AgentOptions } from './loop';
import type { AgentEvent, AgentResult, TurnRecord } from './types';

/**
 * Keeps runs on record. A sink gets the run when it starts, each turn as it
 * ends and the result; `recordedRun` drives a run through one.
 */

export interface RunMeta {
  /** What the run is for, such as `strategy_author`. */
  kind: string;
  ownerId?: string | null;
  promptVersion?: string | null;
  meta?: Record<string, unknown>;
}

export interface RunSink {
  start(runId: string, model: string, meta: RunMeta): Promise<void>;
  turn(runId: string, record: TurnRecord): Promise<void>;
  finish(result: AgentResult): Promise<void>;
}

/** Postgres: `agent_runs` and `agent_turns`. */
export class PostgresRunSink implements RunSink {
  constructor(private readonly db: Database) {}

  async start(runId: string, model: string, meta: RunMeta) {
    await this.db.insert(agentRuns).values({
      id: runId,
      kind: meta.kind,
      ownerId: meta.ownerId ?? null,
      model,
      promptVersion: meta.promptVersion ?? null,
      meta: meta.meta ?? {},
    });
  }

  async turn(runId: string, record: TurnRecord) {
    await this.db.insert(agentTurns).values({
      runId,
      turn: record.turn,
      servedModel: record.servedModel,
      record: record as unknown as Record<string, unknown>,
    });
  }

  async finish(r: AgentResult) {
    await transition(this.db, {
      table: agentRuns,
      machine: agentRunStates,
      idColumn: agentRuns.id,
      stateColumn: agentRuns.status,
      stateKey: 'status',
      id: r.runId,
      to: 'done',
      set: {
        stopReason: r.stopReason,
        ok: r.ok,
        error: r.error,
        turns: r.turns.length,
        toolCalls: r.toolCalls,
        usage: r.usage as unknown as Record<string, unknown>,
        output: r.output,
        messages: r.messages,
        endedAt: new Date(),
      },
    });
  }
}

/** One JSON line per start, turn and result: for scripts and benchmarks. */
export class JsonlRunSink implements RunSink {
  constructor(private readonly path: string) {}
  private write(line: Record<string, unknown>) {
    appendFileSync(
      this.path,
      JSON.stringify({ at: new Date().toISOString(), ...line }) + '\n',
    );
  }
  start(runId: string, model: string, meta: RunMeta) {
    this.write({ type: 'start', runId, model, ...meta });
    return Promise.resolve();
  }
  turn(runId: string, record: TurnRecord) {
    this.write({ type: 'turn', runId, record });
    return Promise.resolve();
  }
  finish(result: AgentResult) {
    this.write({ type: 'result', ...result });
    return Promise.resolve();
  }
}

/**
 * Runs an agent with every turn recorded. A sink failure stops the run: an
 * agent whose actions cannot be recorded does not keep acting.
 */
export async function recordedRun(
  sink: RunSink,
  meta: RunMeta,
  options: AgentOptions,
  onEvent?: (event: AgentEvent) => void,
): Promise<AgentResult> {
  const controller = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal;
  const run = query({ ...options, signal });
  let sinkError: Error | null = null;
  let runId: string | null = null;
  for (;;) {
    const next = await run.next();
    if (next.done) {
      const result = next.value;
      if (sinkError) {
        result.ok = false;
        result.error = `recording failed: ${sinkError.message}`;
      }
      // Best effort: the caller already has the result, and a failed close
      // leaves the run row 'running' with its turns on record.
      if (runId) await sink.finish(result).catch(() => undefined);
      if (sinkError) throw sinkError;
      return result;
    }
    const e = next.value;
    onEvent?.(e);
    if (sinkError) continue;
    try {
      if (e.type === 'start') {
        await sink.start(e.runId, e.model, meta);
        runId = e.runId;
      } else if (e.type === 'turn' && runId) await sink.turn(runId, e.record);
    } catch (err) {
      sinkError = err instanceof Error ? err : new Error(String(err));
      controller.abort();
    }
  }
}
