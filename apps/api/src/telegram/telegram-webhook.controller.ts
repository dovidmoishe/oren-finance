import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { Public } from '../auth/public.decorator';
import { ParsedBody, type Parsed } from '../mcp/http/parsed-body.decorator';
import { telegramConfig, type TelegramConfig } from './telegram.config';
import { TelegramBot, telegramUpdate } from './telegram-bot.service';

/** True when `given` equals `expected`, compared in constant time. Pure. */
export function secretMatches(expected: string, given: unknown): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Telegram's webhook. Public because Telegram has no Oren session: it proves
 * itself with the `secret_token` we gave setWebhook, echoed in
 * X-Telegram-Bot-Api-Secret-Token and checked below before anything else.
 * A chat only ever acts on the account it is linked to.
 */
@Controller('telegram')
export class TelegramWebhookController {
  private readonly config: TelegramConfig | null;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    private readonly bot: TelegramBot,
  ) {
    this.config = telegramConfig(env);
  }

  @Public()
  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: unknown,
    @ParsedBody(telegramUpdate) update: Parsed<typeof telegramUpdate>,
  ) {
    if (!this.config) throw new NotFoundException();
    if (!secretMatches(this.config.webhookSecret, secret))
      throw new ForbiddenException();
    // A shape we don't read still gets a 200, or Telegram retries it forever.
    if (update.success) await this.bot.handle(update.data);
    return { ok: true };
  }
}
