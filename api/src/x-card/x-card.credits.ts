import { Inject, Injectable, Logger } from '@nestjs/common';
import { gte, sql } from 'drizzle-orm';
import { APP_ENV, DRIZZLE } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import type { Database } from '../database/database.provider';
import { xApiReads, xCardAlerts } from '../database/schema';
import { SenviokEmailService } from '../senviok/senviok.service';

/** X pay-per-use prices: a profile and a post read. */
export const PROFILE_USD = 0.01;
export const POST_USD = 0.005;
const THRESHOLDS = [0.5, 0.8, 0.95];

/**
 * Keeps a running estimate of X API spend and emails the operator before the prepaid
 * credits run out, and again when X stops answering for lack of credits. Each alert is
 * sent once (per budget for thresholds, per day for "out of credits").
 */
@Injectable()
export class XCreditMonitor {
  private readonly logger = new Logger(XCreditMonitor.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly email: SenviokEmailService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Records a read and sends any threshold alert it crosses. Never throws. */
  async record(profiles: number, posts: number): Promise<void> {
    if (!profiles && !posts) return;
    try {
      const usd = profiles * PROFILE_USD + posts * POST_USD;
      await this.db
        .insert(xApiReads)
        .values({ profiles, posts, usd: usd.toFixed(4) });
      const budget = this.env.X_CARD_CREDITS_USD;
      if (!budget) return;
      const spent = await this.spent();
      for (const threshold of THRESHOLDS) {
        if (spent < budget * threshold) continue;
        const percent = Math.round(threshold * 100);
        await this.alertOnce(
          `credits:${budget}:${percent}`,
          `Oren X cards: ${percent}% of X credits used`,
          [
            `About $${spent.toFixed(2)} of the $${budget.toFixed(2)} in X credits is used.`,
            'Top up in the X developer console, then set X_CARD_CREDITS_USD to the new total.',
            'When the credits run out, new cards fall back to interests until you top up.',
          ],
        );
      }
    } catch (error) {
      this.logger.warn(`X spend record failed: ${message(error)}`);
    }
  }

  /** X refused a read for lack of credits. Never throws. */
  async exhausted(): Promise<void> {
    try {
      const day = new Date().toISOString().slice(0, 10);
      await this.alertOnce(
        `exhausted:${day}`,
        'Oren X cards: X is out of credits',
        [
          'X stopped reading posts because the prepaid credits ran out.',
          'New cards are being made from interests instead. Top up in the X developer console to read posts again.',
        ],
      );
    } catch (error) {
      this.logger.warn(`X credit alert failed: ${message(error)}`);
    }
  }

  async spent(): Promise<number> {
    const since = this.env.X_CARD_CREDITS_SINCE;
    const [row] = await this.db
      .select({ total: sql<string>`coalesce(sum(${xApiReads.usd}), 0)` })
      .from(xApiReads)
      .where(since ? gte(xApiReads.createdAt, since) : undefined);
    return Number(row?.total ?? 0);
  }

  private async alertOnce(key: string, subject: string, lines: string[]) {
    const claimed = await this.db
      .insert(xCardAlerts)
      .values({ key })
      .onConflictDoNothing()
      .returning({ key: xCardAlerts.key });
    if (!claimed.length) return;
    const to = this.env.X_CARD_ALERT_EMAIL?.split(',')
      .map((address) => address.trim())
      .filter(Boolean);
    this.logger.warn(`${subject}. ${lines[0]}`);
    if (!to?.length) return;
    for (const address of to) {
      await this.email
        .sendEmail({ to: address, subject, text: lines.join('\n\n') })
        .catch((error: unknown) =>
          this.logger.warn(`X credit alert email failed: ${message(error)}`),
        );
    }
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
