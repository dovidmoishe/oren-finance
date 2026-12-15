import type { RunSink } from '../agent-loop/recorder';

/** Keep usage and timing without copying the private draft to run history. */
export function authorAudit(sink: RunSink): RunSink {
  return {
    start: (id, model, { kind, ownerId, promptVersion }) =>
      sink.start(id, model, { kind, ownerId, promptVersion }),
    turn: (id, record) =>
      sink.turn(id, {
        ...record,
        text: '',
        tools: record.tools.map((tool) => ({ ...tool, input: null })),
      }),
    finish: (result) =>
      sink.finish({
        ...result,
        messages: [],
        turns: result.turns.map((turn) => ({ ...turn, text: '', tools: [] })),
        output: null,
        text: '',
        error: result.error ? result.stopReason : null,
      }),
  };
}
