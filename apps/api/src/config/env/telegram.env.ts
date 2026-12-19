import { text } from '../env-fields';

/** The Telegram bot. With any of the three unset, Telegram is off. */
export interface TelegramEnv {
  /** BotFather token. Server-only; never logged. */
  TELEGRAM_BOT_TOKEN?: string;
  /** The `secret_token` given to setWebhook; Telegram echoes it on every update. */
  TELEGRAM_WEBHOOK_SECRET?: string;
  /** The bot's username without the @, for t.me links. */
  TELEGRAM_BOT_USERNAME?: string;
}

export const telegramFields = {
  TELEGRAM_BOT_TOKEN: text(),
  TELEGRAM_WEBHOOK_SECRET: text(),
  TELEGRAM_BOT_USERNAME: text(),
};
