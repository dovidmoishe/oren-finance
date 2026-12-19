import { Injectable } from '@nestjs/common';
import { TelegramLinkRepository } from '../telegram-link.repository';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';

/** `/new`: the next message starts a fresh conversation with Oren. */
@Injectable()
export class NewCommand implements TelegramCommand {
  readonly name = 'new';
  readonly summary = 'Start a new conversation';
  readonly needsLink = true;

  constructor(private readonly links: TelegramLinkRepository) {}

  async run({ chatId }: TelegramCommandContext) {
    await this.links.setThread(chatId, null);
    return 'New conversation. What would you like to know?';
  }
}
