import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { AGENT_MESSAGE_MAX_LENGTH } from '../agent/agent.controller';
import { AgentService } from '../agent/agent.service';
import { AgentModelService } from '../agent/models/agent-models.service';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { AgentUsageLimit } from '../common/rate-limit';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { CHAT_COPY } from './commands/telegram-copy';
import { TelegramClient } from './telegram.client';
import {
  TelegramLinkRepository,
  type TelegramLink,
} from './telegram-link.repository';
import { splitTelegramText, toTelegramText } from './telegram-text';
import { TelegramTrading } from './telegram-trading.service';

/** Telegram shows "typing…" for about 5 seconds per chat action. */
const TYPING_EVERY_MS = 4_000;

/**
 * Plain messages in a linked chat: a conversation with the Oren agent, as in
 * the app's chat. It runs as the linked account and its embedded wallet, both
 * looked up on the server; nothing in the message picks the account. Trades
 * go through the MCP server's trade tools (see TelegramTrading).
 * A reply still being written when the API restarts is lost; the user asks again.
 */
@Injectable()
export class TelegramChat {
  private readonly logger = new Logger(TelegramChat.name);
  /** Each chat's turn in progress, so a chat's messages are answered in order. */
  private readonly queues = new Map<number, Promise<void>>();
  private readonly appOrigin?: string;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    private readonly agent: AgentService,
    private readonly models: AgentModelService,
    private readonly usage: AgentUsageLimit,
    private readonly auth: PrivyWalletAuth,
    private readonly links: TelegramLinkRepository,
    private readonly client: TelegramClient,
    private readonly trading: TelegramTrading,
  ) {
    this.appOrigin = env.MCP_APP_ORIGIN?.trim() || undefined;
  }

  /**
   * Answers the message after the chat's earlier messages, without waiting:
   * an agent turn can outlast Telegram's webhook timeout. Returns the answer's
   * promise for callers that want it; it never rejects.
   */
  enqueue(link: TelegramLink, text: string): Promise<void> {
    const previous = this.queues.get(link.chatId) ?? Promise.resolve();
    const next = previous.then(() => this.answer(link.chatId, text));
    this.queues.set(link.chatId, next);
    void next.finally(() => {
      if (this.queues.get(link.chatId) === next)
        this.queues.delete(link.chatId);
    });
    return next;
  }

  /** Resolves once every queued message has been answered and sent. */
  async drain(): Promise<void> {
    while (this.queues.size) await Promise.all(this.queues.values());
  }

  private async answer(chatId: number, text: string): Promise<void> {
    const typing = setInterval(() => this.typing(chatId), TYPING_EVERY_MS);
    this.typing(chatId);
    try {
      // Read again: an earlier queued message may have moved the thread, or /new cleared it.
      const link = await this.links.findByChat(chatId);
      if (!link) return;
      for (const part of await this.reply(link, text))
        await this.client.sendMessage(chatId, part);
    } catch (error) {
      this.logger.warn({
        msg: 'Telegram chat reply failed',
        error: error instanceof Error ? error.name : 'unknown',
        chatId,
      });
    } finally {
      clearInterval(typing);
    }
  }

  /** Best effort: a missed "typing…" changes nothing. */
  private typing(chatId: number) {
    this.client.sendChatAction(chatId, 'typing').catch(() => undefined);
  }

  /** The messages to send back for one plain message from a linked chat. */
  async reply(link: TelegramLink, text: string): Promise<string[]> {
    const message = text.trim();
    if (message.length > AGENT_MESSAGE_MAX_LENGTH) return [CHAT_COPY.tooLong];
    let owner: Awaited<ReturnType<PrivyWalletAuth['requireEmbeddedWallet']>>;
    try {
      owner = await this.auth.requireEmbeddedWallet(link.userId);
    } catch (error) {
      if (error instanceof ForbiddenException) return [CHAT_COPY.noWallet];
      throw error;
    }
    const entry = await this.models.resolve(link.userId);
    try {
      this.usage.assertAllowed(owner.wallet, undefined, entry.weight);
    } catch (error) {
      // The only HttpException assertAllowed throws is its 429.
      if (error instanceof HttpException) return [CHAT_COPY.dailyLimit];
      throw error;
    }
    const caller = {
      userId: link.userId,
      ...(owner.email ? { email: owner.email } : {}),
      surface: 'telegram' as const,
      extraTools: await this.trading.toolsFor(owner),
    };
    const ask = (threadId?: string) =>
      this.agent.message(
        {
          walletAddress: owner.wallet,
          message,
          model: entry.id,
          ...(threadId ? { threadId } : {}),
        },
        caller,
      );
    let response: Awaited<ReturnType<AgentService['message']>>;
    try {
      response = await ask(link.threadId ?? undefined);
    } catch (error) {
      // The saved thread is gone or belongs to a wallet the account no longer
      // has: start a new conversation instead of failing every message.
      if (!(error instanceof BadRequestException) || !link.threadId)
        return this.failed(error, link.chatId);
      try {
        response = await ask();
      } catch (retryError) {
        return this.failed(retryError, link.chatId);
      }
    }
    if (response.threadId !== link.threadId)
      await this.links.setThread(link.chatId, response.threadId);
    const plain = toTelegramText(response.message.content, this.appOrigin);
    return plain ? splitTelegramText(plain) : [CHAT_COPY.empty];
  }

  private failed(error: unknown, chatId: number): string[] {
    this.logger.warn({
      msg: 'Oren agent turn failed for Telegram',
      error: error instanceof Error ? error.name : 'unknown',
      chatId,
    });
    return [CHAT_COPY.failed];
  }
}
