import { Logger } from '@nestjs/common';
import type { ChatModel, ModelRequest } from '../agent-loop/types';

const log = new Logger('StrategyCommentary');

class CommentaryTimeout extends Error {
  readonly name = 'CommentaryTimeout';
}

/** An optional explanation must never hold a completed calculation indefinitely. */
async function bounded<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
) {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new CommentaryTimeout());
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function optionalModel(
  select: () => ChatModel | null | Promise<ChatModel | null>,
): Promise<ChatModel | null> {
  try {
    return await bounded(async () => select(), 5000);
  } catch (error) {
    // Provider messages may contain request data. Only log a class identifier
    // and our own description of the operation that failed.
    const kind =
      error instanceof Error ? error.constructor.name : 'UnknownError';
    log.warn({
      msg:
        error instanceof CommentaryTimeout
          ? 'Model selection timed out, using recorded facts'
          : 'Model selection failed, using recorded facts',
      error: /^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(kind)
        ? kind
        : 'UnknownError',
    });
    return null;
  }
}

export function commentaryTurn(model: ChatModel, request: ModelRequest) {
  return bounded((signal) => model.turn({ ...request, signal }), 20000);
}
