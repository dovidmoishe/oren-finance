import { text } from '../env-fields';

/**
 * Email notifications. Kept as raw strings: `notificationSettings` applies the
 * feature rules (exact "true" switches, origin and secret checks) itself.
 */
export interface NotificationsEnv {
  SENVIOK_API_KEY?: string;
  SENVIOK_FROM?: string;
  /**
   * When "true", every opted-in user with a verified email receives the
   * Morning Brief. NOTIFICATION_PILOT_USERS is not consulted. Unset or any
   * other value leaves briefs off.
   */
  MORNING_BRIEF_ENABLED?: string;
  PRICE_ALERTS_ENABLED?: string;
  /**
   * When "true", price alerts are available to every signed-in user with a
   * verified email. Unset or any other value keeps the pilot allowlist.
   * Defaults to off. Does not affect Morning Brief.
   */
  PRICE_ALERTS_PUBLIC?: string;
  TOKENS_ALERT_TIMESTAMPS_VERIFIED?: string;
  /** "true" turns on opt-in email receipts for confirmed trades. */
  TRADE_RECEIPTS_ENABLED?: string;
  /** Comma-separated mints, or "*" for every tradable catalog variant. */
  NOTIFICATION_ALERT_MINTS?: string;
  /** Seconds a last trade may age before a quote is ignored. Default 120. */
  NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS?: string;
  NOTIFICATION_REDIS_URL?: string;
  NOTIFICATION_APP_ORIGIN?: string;
  NOTIFICATION_API_ORIGIN?: string;
  NOTIFICATION_UNSUBSCRIBE_SECRET?: string;
  NOTIFICATION_TOKENS_PER_MINUTE?: string;
  NOTIFICATION_EMAIL_PER_MINUTE?: string;
  NOTIFICATION_PILOT_USERS?: string;
  NOTIFICATION_FIXTURE_MODE?: string;
  NOTIFICATION_FIXTURE_RECIPIENT?: string;
}

export const notificationFields = {
  SENVIOK_API_KEY: text(),
  SENVIOK_FROM: text(),
  MORNING_BRIEF_ENABLED: text(),
  PRICE_ALERTS_ENABLED: text(),
  PRICE_ALERTS_PUBLIC: text(),
  TOKENS_ALERT_TIMESTAMPS_VERIFIED: text(),
  TRADE_RECEIPTS_ENABLED: text(),
  NOTIFICATION_ALERT_MINTS: text(),
  NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS: text(),
  NOTIFICATION_REDIS_URL: text(),
  NOTIFICATION_APP_ORIGIN: text(),
  NOTIFICATION_API_ORIGIN: text(),
  NOTIFICATION_UNSUBSCRIBE_SECRET: text(),
  NOTIFICATION_TOKENS_PER_MINUTE: text(),
  NOTIFICATION_EMAIL_PER_MINUTE: text(),
  NOTIFICATION_PILOT_USERS: text(),
  NOTIFICATION_FIXTURE_MODE: text(),
  NOTIFICATION_FIXTURE_RECIPIENT: text(),
};
