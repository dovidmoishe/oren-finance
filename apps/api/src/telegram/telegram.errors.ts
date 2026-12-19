/**
 * Telegram failures. Messages never carry the bot token or the request URL
 * (which holds it), so they are safe to log and report.
 */
export class TelegramError extends Error {
  override name = 'TelegramError';
}

/** Telegram is not configured on this server. */
export class TelegramDisabledError extends TelegramError {
  override name = 'TelegramDisabledError';
  constructor() {
    super('Telegram is not configured');
  }
}

/** 429: retry the same message after `retryAfterSeconds`. */
export class TelegramRateLimitedError extends TelegramError {
  override name = 'TelegramRateLimitedError';
  readonly retryable = true;
  constructor(readonly retryAfterSeconds: number) {
    super(`Telegram rate limited; retry after ${retryAfterSeconds}s`);
  }
}

/** 403: the user blocked the bot or deleted the chat. The link is marked inactive. */
export class TelegramChatBlockedError extends TelegramError {
  override name = 'TelegramChatBlockedError';
  constructor() {
    super('Telegram refused the chat (403)');
  }
}

/** Telegram did not answer, or answered with an error we can't act on. */
export class TelegramUnavailableError extends TelegramError {
  override name = 'TelegramUnavailableError';
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
