import { Inject, Injectable, Logger } from '@nestjs/common';

/** Counts Oren accounts, stopping after `max`. Accounts live in Privy, not Postgres. */
export type CountAccounts = (max: number) => Promise<number>;
export const COUNT_ACCOUNTS = Symbol('COUNT_ACCOUNTS');

/** Below this, the landing page shows no count at all. */
export const COMMUNITY_MIN_SHOWN = 100;
/** Counting stops here; the page then says "10,000+". */
export const COMMUNITY_COUNT_CAP = 10_000;
export const COMMUNITY_CACHE_MS = 60 * 60_000;
/** After a failed refresh, keep showing the last good count for this long. */
export const COMMUNITY_STALE_MS = 24 * 60 * 60_000;

/** Rounds down so the public number never overstates: 217 shows as 200+, 1,340 as 1,300+. */
export function communityFloor(count: number): number | null {
  if (!Number.isFinite(count) || count < COMMUNITY_MIN_SHOWN) return null;
  const step = count < 1_000 ? 50 : count < 10_000 ? 100 : 1_000;
  return Math.floor(count / step) * step;
}

@Injectable()
export class CommunityService {
  private readonly logger = new Logger(CommunityService.name);
  private cached?: { value: number | null; at: number };
  private inFlight?: Promise<number | null>;

  constructor(
    @Inject(COUNT_ACCOUNTS)
    private readonly countAccounts: CountAccounts | null,
  ) {}

  /** The rounded public account count, or null when it is unknown or too small to show. */
  async traders(now = Date.now()): Promise<number | null> {
    if (!this.countAccounts) return null;
    if (this.cached && now - this.cached.at < COMMUNITY_CACHE_MS)
      return this.cached.value;
    this.inFlight ??= this.refresh(now).finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async refresh(now: number): Promise<number | null> {
    try {
      const value = communityFloor(
        await this.countAccounts!(COMMUNITY_COUNT_CAP),
      );
      this.cached = { value, at: now };
      return value;
    } catch (error) {
      this.logger.warn(
        `Account count failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (this.cached && now - this.cached.at < COMMUNITY_STALE_MS)
        return this.cached.value;
      return null;
    }
  }
}
