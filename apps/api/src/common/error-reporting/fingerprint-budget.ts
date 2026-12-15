/**
 * Caps how many events of one kind a process sends per window, so a failure in
 * a loop cannot use up the month's error quota. Fixed windows per key.
 */
export class FingerprintBudget {
  private readonly windows = new Map<string, { start: number; sent: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 1_000,
  ) {}

  /** Records one event for `key`; false once the key's window is used up. */
  allow(key: string): boolean {
    const now = this.now();
    const current = this.windows.get(key);
    if (current && now - current.start < this.windowMs) {
      if (current.sent >= this.limit) return false;
      current.sent += 1;
      return true;
    }
    if (!current && this.windows.size >= this.maxKeys) this.prune(now);
    this.windows.set(key, { start: now, sent: 1 });
    return true;
  }

  private prune(now: number): void {
    for (const [key, window] of this.windows)
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    // Every key still active: forget the oldest rather than grow without bound.
    if (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next();
      if (!oldest.done) this.windows.delete(oldest.value);
    }
  }
}
