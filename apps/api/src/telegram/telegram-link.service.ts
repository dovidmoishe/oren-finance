import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  TelegramLinkCode,
  TelegramLinkStatus,
} from '@oren/contracts/telegram';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { telegramConfig, type TelegramConfig } from './telegram.config';
import { TelegramTrading } from './telegram-trading.service';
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
    private readonly trading: TelegramTrading,
    private readonly auth: PrivyWalletAuth,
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
    const trading = link ? await this.trading.status(userId) : undefined;
    return {
      enabled: true,
      linked: Boolean(link),
      ...(link?.username ? { username: link.username } : {}),
      ...(trading ? { trading } : {}),
    };
  }

  /**
   * Turns signing in the linked chat on (for 7 days, under the active
   * signing grant) or off. A 404 without a link or while signing in chat
   * is off on this server.
   */
  async setTrading(userId: string, on: boolean): Promise<TelegramLinkStatus> {
    this.requireConfig();
    if (!(await this.links.findByUser(userId))) throw new NotFoundException();
    if (on) {
      const owner = await this.auth.requireEmbeddedWallet(userId);
      if (!(await this.trading.enable(owner))) throw new NotFoundException();
    } else {
      await this.trading.disable(userId);
    }
    return this.status(userId);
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
    await this.trading.disable(userId);
  }

  /**
   * Binds the chat to the code's account if the code is still good. A new
   * link starts without permission to sign trades in chat.
   */
  async claim(code: string, owner: TelegramChatOwner): Promise<ClaimResult> {
    const result = await this.links.claimAndLink(hashLinkCode(code), owner);
    if (result.kind === 'linked') await this.trading.disable(result.userId);
    return result;
  }
}
