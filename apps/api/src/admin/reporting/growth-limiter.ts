export class GrowthLimiter {
  private readonly buckets = new Map<
    string,
    { count: number; reset: number }
  >();

  allow(ip: string, now: number): boolean {
    // Fixed windows expire in insertion order. Never evict a live counter.
    for (const [key, bucket] of this.buckets) {
      if (bucket.reset > now) break;
      this.buckets.delete(key);
    }
    const current = this.buckets.get(ip);
    if (current) {
      if (current.count >= 60) return false;
      current.count++;
      return true;
    }
    if (this.buckets.size >= 5000) return false;
    this.buckets.set(ip, { count: 1, reset: now + 60_000 });
    return true;
  }
}
