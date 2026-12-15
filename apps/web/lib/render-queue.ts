/** Thrown when the render queue is full: the caller answers 503 and the client retries. */
export class RenderBusyError extends Error {
  constructor() {
    super("Renderer is busy");
  }
}

/**
 * A process-wide limit for CPU-heavy renders (Satori and sharp share the web server's CPU
 * and memory). Up to `slots` run at once and `waiting` more queue in order; past that,
 * work is refused with `RenderBusyError` instead of piling up.
 */
export function renderQueue({ slots, waiting: limit }: { slots: number; waiting: number }) {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async function queued<T>(work: () => Promise<T>): Promise<T> {
    if (running < slots) running += 1;
    else {
      if (waiting.length >= limit) throw new RenderBusyError();
      // A finishing render hands its slot straight over, so `running` stays the same.
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
