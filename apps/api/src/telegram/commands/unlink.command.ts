import { Injectable } from '@nestjs/common';
import { TelegramLinkRepository } from '../telegram-link.repository';
import { TelegramTrading } from '../telegram-trading.service';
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

  constructor(
    private readonly links: TelegramLinkRepository,
    private readonly trading: TelegramTrading,
  ) {}

  async run({ chatId, link }: TelegramCommandContext) {
    await this.links.unlinkChat(chatId);
    // needsLink: the bot runs this only in a linked chat.
    if (link) await this.trading.disable(link.userId);
    return 'Unlinked. This chat is no longer connected to your Oren account.';
  }
}
