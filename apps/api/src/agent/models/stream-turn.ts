import type {
  ChatModel,
  ModelRequest,
  ModelResponse,
} from '../../agent-loop/types';

export type TurnEvent =
  | { type: 'text'; delta: string }
  /** The adapter is retrying: text streamed so far this turn is void. */
  | { type: 'retry' };

/**
 * Runs one model turn and yields its streamed text as it arrives, so an async
 * generator (chat's SSE stream) can pass it on. Returns the full response.
 */
export async function* streamTurn(
  model: ChatModel,
  request: Omit<ModelRequest, 'onText' | 'onRetry'>,
): AsyncGenerator<TurnEvent, ModelResponse> {
  const queue: TurnEvent[] = [];
  let wake: (() => void) | undefined;
  const notify = () => {
    wake?.();
    wake = undefined;
  };
  let settled:
    | { ok: true; value: ModelResponse }
    | { ok: false; error: unknown }
    | undefined;

  model
    .turn({
      ...request,
      onText: (delta) => {
        queue.push({ type: 'text', delta });
        notify();
      },
      onRetry: () => {
        queue.push({ type: 'retry' });
        notify();
      },
    })
    .then(
      (value) => {
        settled = { ok: true, value };
      },
      (error: unknown) => {
        settled = { ok: false, error };
      },
    )
    .finally(notify);

  for (;;) {
    while (queue.length) yield queue.shift()!;
    if (settled) {
      if (settled.ok) return settled.value;
      throw settled.error;
    }
    await new Promise<void>((resolve) => {
      wake = resolve;
    });
  }
}
