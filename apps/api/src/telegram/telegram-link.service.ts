import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  TelegramLinkCode,
  TelegramLinkStatus,
} from '@oren/contracts/telegram';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { telegramConfig, type TelegramConfig } from './telegram.config';
import {
  TelegramLinkRepository,
  type ClaimResult,
  type TelegramChatOwner,
} from './telegram-link.repository';

/** How long a link code works. */
export const LINK_CODE_TTL_MS = 10 * 60 * 1000;

/** Only this hash of a code is stored. */
export function hashLinkCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** Links Oren accounts to Telegram chats with single-use codes. */
@Injectable()
export class TelegramLinkService {
  private readonly config: TelegramConfig | null;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    private readonly links: TelegramLinkRepository,
  ) {
    this.config = telegramConfig(env);
  }

  get enabled(): boolean {
    return this.config !== null;
  }

  /** A 404 while Telegram is off. */
  private requireConfig(): TelegramConfig {
    if (!this.config) throw new NotFoundException();
    return this.config;
  }

  async status(userId: string): Promise<TelegramLinkStatus> {
    if (!this.config) return { enabled: false, linked: false };
    const link = await this.links.findByUser(userId);
    return {
      enabled: true,
      linked: Boolean(link),
      ...(link?.username ? { username: link.username } : {}),
    };
  }

  /** A fresh single-use code, as a t.me link that opens the bot with it. */
  async createLinkCode(userId: string): Promise<TelegramLinkCode> {
    const { botUsername } = this.requireConfig();
    // 24 bytes of base64url: 32 characters, inside Telegram's start-parameter alphabet.
    const code = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
    await this.links.createCode(userId, hashLinkCode(code), expiresAt);
    return {
      url: `https://t.me/${encodeURIComponent(botUsername)}?start=${code}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async unlink(userId: string): Promise<void> {
    this.requireConfig();
    await this.links.unlinkUser(userId);
  }

  /** Binds the chat to the code's account if the code is still good. */
  claim(code: string, owner: TelegramChatOwner): Promise<ClaimResult> {
    return this.links.claimAndLink(hashLinkCode(code), owner);
  }
}
