import { sleep as realSleep } from './errors';

/**
 * Keeps requests under a gateway's rate limit before the gateway has to
 * refuse them. Cencori allows 60 requests per 60 seconds per project, counted
 * across every model and run on that project's key, so one limiter is shared
 * by every model built on the same key.
 *
 * It is a sliding window: a request may start when fewer than `limit`
 * started in the last `windowMs`. A 429 with a retry-after pauses everyone.
 */
export class RequestLimiter {
  private readonly starts: number[] = [];
  private pausedUntil = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (
      ms: number,
      signal?: AbortSignal,
    ) => Promise<void> = realSleep,
  ) {
    if (limit < 1 || windowMs < 1)
      throw new Error('limit and window must be positive');
  }

  /** Waits for a slot. Callers are served in arrival order. */
  acquire(signal?: AbortSignal): Promise<void> {
    const turn = this.queue.then(() => this.waitForSlot(signal));
    // A cancelled waiter must not block the ones behind it.
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  /** Called on a 429: nobody starts a request until the gateway says so. */
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }

  private async waitForSlot(signal?: AbortSignal) {
    for (;;) {
      const now = this.now();
      while (this.starts.length && this.starts[0] <= now - this.windowMs)
        this.starts.shift();
      const wait = Math.max(
        this.pausedUntil - now,
        this.starts.length >= this.limit
          ? this.starts[0] + this.windowMs - now
          : 0,
      );
      if (wait <= 0) {
        this.starts.push(now);
        return;
      }
      await this.sleep(wait, signal);
    }
  }
}
