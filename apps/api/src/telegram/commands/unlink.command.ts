import { Injectable } from '@nestjs/common';
import { TelegramLinkRepository } from '../telegram-link.repository';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';

/** `/unlink`: disconnects this chat from its Oren account. */
@Injectable()
export class UnlinkCommand implements TelegramCommand {
  readonly name = 'unlink';
  readonly summary = 'Disconnect this chat from Oren';
  readonly needsLink = true;

  constructor(private readonly links: TelegramLinkRepository) {}

  async run({ chatId }: TelegramCommandContext) {
    await this.links.unlinkChat(chatId);
    return 'Unlinked. This chat is no longer connected to your Oren account.';
  }
}
