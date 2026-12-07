import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';

/** The variables notification settings read, as the validated config holds them. */
export type NotificationEnv = Partial<
  Pick<
    Record<keyof AppEnv, string>,
    | 'DEPLOYMENT_ENV'
    | 'SENVIOK_API_KEY'
    | 'SENVIOK_FROM'
    | 'MORNING_BRIEF_ENABLED'
    | 'PRICE_ALERTS_ENABLED'
    | 'PRICE_ALERTS_PUBLIC'
    | 'TOKENS_ALERT_TIMESTAMPS_VERIFIED'
    | 'TRADE_RECEIPTS_ENABLED'
    | 'NOTIFICATION_ALERT_MINTS'
    | 'NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS'
    | 'NOTIFICATION_REDIS_URL'
    | 'NOTIFICATION_APP_ORIGIN'
    | 'NOTIFICATION_API_ORIGIN'
    | 'NOTIFICATION_UNSUBSCRIBE_SECRET'
    | 'NOTIFICATION_TOKENS_PER_MINUTE'
    | 'NOTIFICATION_EMAIL_PER_MINUTE'
    | 'NOTIFICATION_PILOT_USERS'
    | 'NOTIFICATION_FIXTURE_MODE'
    | 'NOTIFICATION_FIXTURE_RECIPIENT'
  >
>;

export type NotificationSettings = ReturnType<typeof notificationSettings>;

/**
 * Notification settings from the validated config (APP_ENV). `settings()` is
 * derived on each call, which is cheap; a test changes the env object it
 * passed in to switch a feature mid-test.
 */
@Injectable()
export class NotificationConfig {
  constructor(@Inject(APP_ENV) readonly env: NotificationEnv) {}

  settings(): NotificationSettings {
    return notificationSettings(this.env);
  }
}

export function notificationSettings(env: NotificationEnv) {
  const preview = env.DEPLOYMENT_ENV === 'preview';
  const fixture = env.NOTIFICATION_FIXTURE_MODE === 'true';
  const safe = !preview || fixture;
  const origin = env.NOTIFICATION_APP_ORIGIN?.trim();
  const apiOrigin = env.NOTIFICATION_API_ORIGIN?.trim() || origin;
  const fixtureRecipient =
    env.NOTIFICATION_FIXTURE_RECIPIENT?.trim().toLowerCase();
  const validOrigin = [origin, apiOrigin].every(
    (value) => value && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(value),
  );
  const enabled =
    safe &&
    Boolean(
      validOrigin && (env.NOTIFICATION_UNSUBSCRIBE_SECRET?.length ?? 0) >= 32,
    ) &&
    (!fixture || Boolean(fixtureRecipient));
  const alertMints = new Set(
    (env.NOTIFICATION_ALERT_MINTS ?? '')
      .split(',')
      .map((mint) => mint.trim())
      .filter((mint) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)),
  );
  // "*" allows every tradable catalog variant. Use it only once the feed's
  // freshness and request budget are verified for the whole catalog.
  const alertAllMints = (env.NOTIFICATION_ALERT_MINTS ?? '').trim() === '*';
  const alerts =
    enabled &&
    (alertMints.size > 0 || alertAllMints) &&
    positive(env.NOTIFICATION_TOKENS_PER_MINUTE) > 0 &&
    positive(env.NOTIFICATION_EMAIL_PER_MINUTE) > 0 &&
    env.PRICE_ALERTS_ENABLED === 'true' &&
    env.TOKENS_ALERT_TIMESTAMPS_VERIFIED === 'true';
  return {
    enabled,
    briefs: enabled && env.MORNING_BRIEF_ENABLED === 'true',
    /** Opt-in email receipts for confirmed trades. */
    receipts:
      enabled &&
      env.TRADE_RECEIPTS_ENABLED === 'true' &&
      positive(env.NOTIFICATION_EMAIL_PER_MINUTE) > 0,
    alerts,
    /**
     * Price alerts ignore pilotUsers when this is true. Morning briefs never
     * consult pilotUsers: MORNING_BRIEF_ENABLED schedules every opted-in user.
     */
    alertsPublic: env.PRICE_ALERTS_PUBLIC === 'true',
    alertMints,
    alertAllMints,
    // The last trade may be this old before a quote is ignored. Default 2 min.
    quoteMaxTradeAgeMs:
      (positive(env.NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS) || 120) * 1000,
    fixture,
    fixtureRecipient,
    origin,
    apiOrigin,
    secret: env.NOTIFICATION_UNSUBSCRIBE_SECRET,
    redisUrl: env.NOTIFICATION_REDIS_URL,
    tokensPerMinute: positive(env.NOTIFICATION_TOKENS_PER_MINUTE),
    emailPerMinute: positive(env.NOTIFICATION_EMAIL_PER_MINUTE),
    pilotUsers: new Set(
      (env.NOTIFICATION_PILOT_USERS ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  };
}

export function alertMintAllowed(mint: string, config: NotificationSettings) {
  return config.alertAllMints || config.alertMints.has(mint);
}

export function alertUserAllowed(userId: string, config: NotificationSettings) {
  return config.alertsPublic || config.pilotUsers.has(userId);
}

function positive(value: string | undefined) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}
