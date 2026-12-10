import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  asRawAmount,
  formatRaw,
  rawToUiNumber,
  uiNumberToRaw,
  type RawAmount,
} from '../common/amount';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { SenviokEmailService } from '../senviok/senviok.service';
import {
  USD_DECIMALS,
  XCreditRepository,
  type XReadClaim,
  type XReadOwner,
} from './x-credit.repository';

/** X pay-per-use prices in $0.0001 units: $0.01 a profile, $0.005 a post read. */
export const PROFILE_UNITS = 100n;
export const POST_UNITS = 50n;
const THRESHOLD_PERCENTS = [50, 80, 95];

/** Estimated cost of a read, in $0.0001 units. Pure. */
export function readCostUnits(profiles: number, posts: number): bigint {
  return BigInt(profiles) * PROFILE_UNITS + BigInt(posts) * POST_UNITS;
}

/** Parts of a paid read: profiles and posts asked for, or returned by X. */
export interface XReadParts {
  profiles: number;
  posts: number;
}

export const NO_PARTS: XReadParts = { profiles: 0, posts: 0 };

/** The threshold percents `spent` has reached out of `budget` (both in the same units). Pure. */
export function crossedThresholds(spent: bigint, budget: bigint): number[] {
  if (budget <= 0n) return [];
  return THRESHOLD_PERCENTS.filter(
    (percent) => spent * 100n >= budget * BigInt(percent),
  );
}

/** The UTC day of `now`, as YYYY-MM-DD. Pure. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Midnight UTC at the start of `now`'s day. Pure. */
export function utcDayStart(now: Date): Date {
  return new Date(`${utcDay(now)}T00:00:00Z`);
}

/**
 * Whether a read costing `cost` on top of `spentToday` would pass the daily `cap`
 * (all in $0.0001 units). A cap of 0 is off. Pure.
 */
export function passesDailyCap(
  spentToday: bigint,
  cost: bigint,
  cap: bigint,
): boolean {
  return cap > 0n && spentToday + cost > cap;
}

/**
 * Why a paid read may not start: the account used its paid reads for the day, the
 * day's X spend would pass the cap, or the checks themselves failed (fail closed).
 */
/** `missing`: the read to extend is gone or from an earlier UTC day; start a new one. */
export type XReadRefusal = 'limit' | 'cap' | 'error' | 'missing';

/** A started paid read (record its spend against `readId`), or why it may not start. */
export type XReadStart = { readId: number } | { refused: XReadRefusal };

/**
 * Keeps a running estimate of X API spend and emails the operator before the prepaid
 * credits run out, when X stops answering for lack of credits and when X refuses the
 * token. Each alert is sent once (per budget for thresholds, per UTC day for the others).
 */
@Injectable()
export class XCreditMonitor {
  private readonly logger = new Logger(XCreditMonitor.name);

  constructor(
    private readonly credits: XCreditRepository,
    private readonly email: SenviokEmailService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /**
   * Starts a paid read for `owner` unless it has made `dailyLimit` paid reads today
   * (UTC) or the read, priced at `profiles` and `posts`, would take today's X spend
   * past X_CARD_DAILY_USD_CAP. The read is written with that estimate in the same
   * transaction as the checks, so simultaneous reads can't overshoot the cap; `record`
   * and `release` correct it once X answers. The first refusal by the cap each day
   * emails the operator. Never throws: when the checks fail, the read is refused.
   */
  async startRead(
    owner: XReadOwner,
    profiles: number,
    posts: number,
    dailyLimit: number,
    now = new Date(),
  ): Promise<XReadStart> {
    const usd = asRawAmount(readCostUnits(profiles, posts));
    return this.claim({ privyUserId: owner.privyUserId }, now, () =>
      this.credits.startRead(owner, {
        since: utcDayStart(now),
        dailyLimit,
        usd,
        fitsCap: this.fitsCap(usd),
      }),
    );
  }

  /**
   * Adds another estimated `profiles` and `posts` to a started read (a retry on the
   * same daily slot), unless it would take today's X spend past the cap. Never throws.
   */
  async extendRead(
    readId: number,
    profiles: number,
    posts: number,
    now = new Date(),
  ): Promise<XReadStart> {
    const usd = asRawAmount(readCostUnits(profiles, posts));
    return this.claim({ readId }, now, () =>
      this.credits.extendRead(readId, {
        since: utcDayStart(now),
        usd,
        fitsCap: this.fitsCap(usd),
      }),
    );
  }

  /** Gives back a read X refused without billing, so it doesn't count. Never throws. */
  async cancelRead(readId: number): Promise<void> {
    try {
      await this.credits.cancelRead(readId);
    } catch (error) {
      this.logger.warn({
        msg: 'X read cancel failed',
        error: errorName(error),
        readId,
      });
    }
  }

  /**
   * Records what X `returned` for the parts of a read estimated as `estimated`,
   * replacing that estimate with the exact price, and sends any threshold alert the
   * spend crosses. Never throws: spend tracking must not fail a card.
   */
  async record(
    readId: number,
    returned: XReadParts,
    estimated: XReadParts,
  ): Promise<void> {
    const delta =
      readCostUnits(returned.profiles, returned.posts) -
      readCostUnits(estimated.profiles, estimated.posts);
    if (!returned.profiles && !returned.posts && !delta) return;
    try {
      await this.credits.recordRead(
        readId,
        returned.profiles,
        returned.posts,
        formatRaw(delta, USD_DECIMALS),
      );
    } catch (error) {
      // The estimate stays recorded: spend is over-counted, never under-counted.
      this.logger.warn({
        msg: 'X spend record failed',
        error: errorName(error),
        readId,
        ...returned,
      });
      return;
    }
    await this.alertThresholds();
  }

  /** Takes the estimate for parts X never billed off a read. Never throws. */
  release(readId: number, estimated: XReadParts): Promise<void> {
    return this.record(readId, NO_PARTS, estimated);
  }

  /** X refused a read for lack of credits. Never throws: alerting must not fail a card. */
  async exhausted(): Promise<void> {
    await this.safeAlert(
      `exhausted:${utcDay(new Date())}`,
      'Oren X cards: X is out of credits',
      [
        'X stopped reading posts because the prepaid credits ran out.',
        'New cards are being made from interests instead. Top up in the X developer console to read posts again.',
      ],
    );
  }

  /** X refused the bearer token or the app (401/403). Never throws. */
  async authFailed(status: number): Promise<void> {
    await this.safeAlert(
      `auth:${utcDay(new Date())}`,
      'Oren X cards: X refused the API token',
      [
        `X answered ${status} to a card read, so cards can't read posts.`,
        'Check X_API_BEARER_TOKEN and the app in the X developer console. Until it is fixed, people get interests cards.',
      ],
    );
  }

  /** Estimated spend in dollars, for display. */
  async spent(): Promise<number> {
    return usd(await this.spentUnits());
  }

  private spentUnits() {
    return this.credits.spentSince(this.env.X_CARD_CREDITS_SINCE);
  }

  /** Whether `usd` more fits under today's cap on top of the day's spend. A cap of 0 is off. */
  private fitsCap(usd: RawAmount): (spent: RawAmount) => boolean {
    const cap = uiNumberToRaw(this.env.X_CARD_DAILY_USD_CAP, USD_DECIMALS);
    return (spent) => !passesDailyCap(spent, usd, cap);
  }

  /**
   * Runs one atomic read claim, then alerts on a cap refusal (once a UTC day) or on
   * the credit thresholds the new estimate crosses. Never throws.
   */
  private async claim(
    context: { privyUserId: string } | { readId: number },
    now: Date,
    run: () => Promise<XReadClaim>,
  ): Promise<XReadStart> {
    let claim: XReadClaim;
    try {
      claim = await run();
    } catch (error) {
      this.logger.warn({
        msg: 'X read checks failed',
        error: errorName(error),
        ...context,
      });
      return { refused: 'error' };
    }
    if ('readId' in claim) {
      await this.alertThresholds();
      return { readId: claim.readId };
    }
    if (claim.refused === 'cap') {
      await this.safeAlert(
        `daily-cap:${utcDay(now)}`,
        'Oren X cards: daily X spend cap reached',
        [
          `About $${usd(claim.spent).toFixed(2)} of X reads today; the next read would pass the $${this.env.X_CARD_DAILY_USD_CAP.toFixed(2)} cap in X_CARD_DAILY_USD_CAP.`,
          'New cards are being made from interests until midnight UTC. Raise X_CARD_DAILY_USD_CAP to read posts again today.',
        ],
      );
      return { refused: 'cap' };
    }
    return { refused: claim.refused };
  }

  private async alertThresholds(): Promise<void> {
    const budget = this.env.X_CARD_CREDITS_USD;
    if (!budget) return;
    try {
      const spent = await this.spentUnits();
      for (const percent of crossedThresholds(
        spent,
        uiNumberToRaw(budget, USD_DECIMALS),
      )) {
        await this.alertOnce(
          `credits:${budget}:${percent}`,
          `Oren X cards: ${percent}% of X credits used`,
          [
            `About $${usd(spent).toFixed(2)} of the $${budget.toFixed(2)} in X credits is used.`,
            'Top up in the X developer console, then set X_CARD_CREDITS_USD to the new total.',
            'When the credits run out, new cards fall back to interests until you top up.',
          ],
        );
      }
    } catch (error) {
      this.logger.warn({
        msg: 'X credit threshold check failed',
        error: errorName(error),
      });
    }
  }

  /** `alertOnce` that logs instead of throwing: alerting must not fail a card. */
  private async safeAlert(key: string, subject: string, lines: string[]) {
    try {
      await this.alertOnce(key, subject, lines);
    } catch (error) {
      this.logger.warn({
        msg: 'X card alert failed',
        alert: key,
        error: errorName(error),
      });
    }
  }

  /**
   * Emails the alert unless it was already sent. With no recipient configured, or
   * when every email fails, the alert is not marked sent, so it goes out the next
   * time it is due (once an address is set or email works again).
   */
  private async alertOnce(key: string, subject: string, lines: string[]) {
    const to = this.env.X_CARD_ALERT_EMAIL?.split(',')
      .map((address) => address.trim())
      .filter(Boolean);
    const log = { msg: subject, alert: key, detail: lines[0] };
    if (!to?.length) {
      this.logger.warn({ ...log, emailed: false });
      return;
    }
    if (!(await this.credits.claimAlert(key))) return;
    this.logger.warn(log);
    let delivered = false;
    for (const address of to) {
      try {
        await this.email.sendEmail({
          to: address,
          subject,
          text: lines.join('\n\n'),
        });
        delivered = true;
      } catch (error) {
        this.logger.warn({
          msg: 'X credit alert email failed',
          alert: key,
          error: errorName(error),
        });
      }
    }
    if (!delivered) await this.credits.releaseAlert(key);
  }
}

/** Display only. */
function usd(units: bigint): number {
  return rawToUiNumber(units, USD_DECIMALS);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}
