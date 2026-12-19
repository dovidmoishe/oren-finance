import type { TelegramLink } from '../telegram-link.repository';

/** Server-side facts about the message. Nothing here comes from the text but `args`. */
export interface TelegramCommandContext {
  chatId: number;
  telegramUserId: number;
  username?: string;
  /** What followed the command, trimmed. */
  args: string;
  /** The chat's link, or null for a chat not linked to an Oren account. */
  link: TelegramLink | null;
  /** Every registered command, for /help. */
  commands: readonly Pick<TelegramCommand, 'name' | 'summary'>[];
}

/**
 * One bot command, registered under TELEGRAM_COMMANDS. A command that needs a
 * link only runs in a linked chat, and acts only on that link's account.
 */
export interface TelegramCommand {
  /** Without the slash, e.g. `agents`. */
  readonly name: string;
  /** One line for /help; empty hides the command from it. */
  readonly summary: string;
  readonly needsLink: boolean;
  /** The plain-text reply. */
  run(context: TelegramCommandContext): Promise<string>;
}

export const TELEGRAM_COMMANDS = Symbol('TELEGRAM_COMMANDS');
