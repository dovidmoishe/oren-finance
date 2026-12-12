/**
 * A process-local map whose entries expire after `ttlMs` and which holds at most
 * `capacity` entries, dropping the least recently used first. The API runs as a
 * single instance, so process memory is the shared state; a restart empties it.
 */
export class BoundedTtlMap<K, V> {
  private readonly entries = new Map<K, { value: V; expires: number }>();

  constructor(
    readonly ttlMs: number,
    readonly capacity: number,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  /** The live value for `key`, marking it recently used; undefined once it expired. */
  get(key: K, now = Date.now()): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= now) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, now = Date.now()): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: now + this.ttlMs });
    // Map keeps insertion order, and `get` re-inserts, so the first key is the least recently used.
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.capacity) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: K): void {
    this.entries.delete(key);
  }
}
