import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  TELEGRAM_COMMANDS,
  type TelegramCommand,
} from './commands/telegram-command';
import { COPY } from './commands/telegram-copy';
import { TelegramClient } from './telegram.client';
import { TelegramChat } from './telegram-chat.service';
import { TelegramLinkRepository } from './telegram-link.repository';

/**
 * The part of a Telegram update the bot reads. Other update kinds (edits,
 * callbacks, channel posts) parse with no `message` and are ignored.
 */
export const telegramUpdate = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({ id: z.number().int(), type: z.string() }),
      from: z
        .object({ id: z.number().int(), username: z.string().optional() })
        .optional(),
      text: z.string().optional(),
    })
    .optional(),
});
export type TelegramUpdate = z.output<typeof telegramUpdate>;

/** `/pause@OrenBot Steady QQQ` → `pause`, `Steady QQQ`. Null for text that isn't a command. Pure. */
export function parseCommand(
  text: string,
): { name: string; args: string } | null {
  const match = /^\/([A-Za-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(
    text.trim(),
  );
  if (!match) return null;
  return { name: match[1].toLowerCase(), args: (match[2] ?? '').trim() };
}

/**
 * Answers text messages in private chats: a command runs its handler, and any
 * other text in a linked chat goes to the Oren agent.
 */
@Injectable()
export class TelegramBot {
  private readonly logger = new Logger(TelegramBot.name);
  private readonly byName = new Map<string, TelegramCommand>();

  constructor(
    @Inject(TELEGRAM_COMMANDS)
    private readonly commands: readonly TelegramCommand[],
    private readonly links: TelegramLinkRepository,
    private readonly client: TelegramClient,
    private readonly chat: TelegramChat,
  ) {
    for (const command of commands) {
      if (this.byName.has(command.name))
        throw new Error(`Duplicate Telegram command: ${command.name}`);
      this.byName.set(command.name, command);
    }
  }

  /**
   * The reply for one update, or null when the bot stays quiet or a plain
   * message went to the agent, which answers on its own.
   */
  async reply(update: TelegramUpdate): Promise<string | null> {
    const message = update.message;
    if (!message?.text || !message.from || message.chat.type !== 'private')
      return null;
    const chatId = message.chat.id;
    const link = (await this.links.findByChat(chatId)) ?? null;
    // Writing to the bot again undoes a block (403) seen earlier.
    if (link && !link.active) await this.links.setActive(chatId, true);
    const parsed = parseCommand(message.text);
    if (!parsed) {
      if (!link) return COPY.linkFirst;
      void this.chat.enqueue(link, message.text);
      return null;
    }
    const command = this.byName.get(parsed.name);
    if (!command) return link ? COPY.unknown : COPY.linkFirst;
    if (command.needsLink && !link) return COPY.linkFirst;
    return command.run({
      chatId,
      telegramUserId: message.from.id,
      username: message.from.username,
      args: parsed.args,
      link,
      commands: this.commands,
    });
  }

  /** Handles an update and sends the reply. Failures are logged, never thrown. */
  async handle(update: TelegramUpdate): Promise<void> {
    try {
      const text = await this.reply(update);
      if (text && update.message)
        await this.client.sendMessage(update.message.chat.id, text);
    } catch (error) {
      // Telegram gets its 200 either way; a retried update would run the command twice.
      this.logger.warn({
        msg: 'Telegram update failed',
        error: error instanceof Error ? error.name : 'unknown',
        updateId: update.update_id,
      });
    }
  }
}
