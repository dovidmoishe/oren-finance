import type { AppEnv } from '../config/env.schema';

export interface TelegramConfig {
  token: string;
  webhookSecret: string;
  botUsername: string;
}

type TelegramFields = Pick<
  AppEnv,
  'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_WEBHOOK_SECRET' | 'TELEGRAM_BOT_USERNAME'
>;

/** The bot's settings, or null when any is unset: Telegram is then off. */
export function telegramConfig(env: TelegramFields): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const botUsername = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '');
  if (!token || !webhookSecret || !botUsername) return null;
  return { token, webhookSecret, botUsername };
}
