import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { telegramConfig } from './telegram.config';
import {
  TelegramChatBlockedError,
  TelegramDisabledError,
  TelegramRateLimitedError,
  TelegramUnavailableError,
} from './telegram.errors';
import { TelegramLinkRepository } from './telegram-link.repository';
import { TELEGRAM_MAX_TEXT } from './telegram-text';

const API_ORIGIN = 'https://api.telegram.org';
const TIMEOUT_MS = 8_000;
/** Used when a 429 comes without `retry_after`. */
const DEFAULT_RETRY_AFTER_S = 5;

/** The part of an error answer we act on. */
const answer = z.object({
  parameters: z
    .object({ retry_after: z.number().int().nonnegative().optional() })
    .optional(),
});

/**
 * Sends messages to Telegram chats as the bot. Text goes out plain (no
 * parse_mode), so names and explanations need no escaping. The bot token sits
 * in the URL path, so neither the URL nor a fetch error ever leaves here.
 */
@Injectable()
export class TelegramClient {
  private readonly token?: string;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    private readonly links: TelegramLinkRepository,
  ) {
    this.token = telegramConfig(env)?.token;
  }

  sendMessage(chatId: number, text: string): Promise<void> {
    return this.call('sendMessage', chatId, {
      text: text.slice(0, TELEGRAM_MAX_TEXT),
      link_preview_options: { is_disabled: true },
    });
  }

  /** Shows "typing…" in the chat for a few seconds. */
  sendChatAction(chatId: number, action: 'typing'): Promise<void> {
    return this.call('sendChatAction', chatId, { action });
  }

  private async call(
    method: 'sendMessage' | 'sendChatAction',
    chatId: number,
    fields: Record<string, unknown>,
  ): Promise<void> {
    if (!this.token) throw new TelegramDisabledError();
    let response: Response;
    try {
      response = await fetch(`${API_ORIGIN}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, ...fields }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // The fetch error can quote the URL, and with it the token: drop it.
      throw new TelegramUnavailableError('Telegram did not answer');
    }
    if (response.ok) return;
    const body = answer.safeParse(await response.json().catch(() => null));
    if (response.status === 429)
      throw new TelegramRateLimitedError(
        (body.success && body.data.parameters?.retry_after) ||
          DEFAULT_RETRY_AFTER_S,
      );
    if (response.status === 403) {
      await this.links.setActive(chatId, false);
      throw new TelegramChatBlockedError();
    }
    throw new TelegramUnavailableError(
      `Telegram answered ${response.status}`,
      response.status,
    );
  }
}
