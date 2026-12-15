import { z } from 'zod';
import { integerAtLeast, text } from '../env-fields';

/** X stock cards. */
export interface XCardEnv {
  /** Server-only X API bearer (pay-per-use) for X stock cards. Unset turns cards off. */
  X_API_BEARER_TOKEN?: string;
  /** Total X credits loaded, in USD. Alerts go out at 50%, 80% and 95% of it; 0 turns those off. */
  X_CARD_CREDITS_USD: number;
  /**
   * Hard stop on estimated X spend per UTC day, in USD (default 5). A read that would
   * pass it is not made and the person gets an interests card; 0 turns the stop off.
   */
  X_CARD_DAILY_USD_CAP: number;
  /** Count X spend from this date (YYYY-MM-DD) onward; unset counts every read. */
  X_CARD_CREDITS_SINCE?: Date;
  /** Where credit alerts are emailed (comma-separated). */
  X_CARD_ALERT_EMAIL?: string;
  /** Original posts read per card (5 to 100). About $0.005 each. */
  X_CARD_POSTS: number;
}

/** A dollar amount of 0 or more; unset is `fallback`. */
const usd = (fallback = 0) =>
  text().transform((value, ctx) => {
    const parsed = Number(value ?? fallback);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    ctx.addIssue({
      code: 'custom',
      message: 'must be a dollar amount of 0 or more',
    });
    return z.NEVER;
  });

/** A UTC day as YYYY-MM-DD, read as midnight UTC. */
const day = () =>
  text().transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value))
      return new Date(`${value}T00:00:00Z`);
    ctx.addIssue({ code: 'custom', message: 'must be YYYY-MM-DD' });
    return z.NEVER;
  });

export const xCardFields = {
  X_API_BEARER_TOKEN: text(),
  X_CARD_CREDITS_USD: usd(),
  X_CARD_DAILY_USD_CAP: usd(5),
  X_CARD_CREDITS_SINCE: day(),
  X_CARD_ALERT_EMAIL: text(),
  X_CARD_POSTS: integerAtLeast(1, 30).transform((posts) =>
    Math.min(100, Math.max(5, posts)),
  ),
};
