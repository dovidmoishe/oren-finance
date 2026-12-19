import { Injectable } from '@nestjs/common';
import { TelegramLinkService } from '../telegram-link.service';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';
import { COPY } from './telegram-copy';

/** The alphabet and length Telegram allows for a start parameter. */
const CODE = /^[A-Za-z0-9_-]{1,64}$/;

/** `/start <code>`: what the t.me link sends. Links this chat to the code's account. */
@Injectable()
export class StartCommand implements TelegramCommand {
  readonly name = 'start';
  readonly summary = '';
  readonly needsLink = false;

  constructor(private readonly linking: TelegramLinkService) {}

  async run({
    args,
    link,
    chatId,
    telegramUserId,
    username,
  }: TelegramCommandContext) {
    if (!args)
      return link
        ? 'This chat is linked to Oren. Send /help to see what I can do.'
        : COPY.linkFirst;
    if (!CODE.test(args)) return COPY.codeRefused;
    const result = await this.linking.claim(args, {
      chatId,
      telegramUserId,
      username,
    });
    if (result.kind === 'refused') return COPY.codeRefused;
    if (result.kind === 'chat_taken')
      return 'This chat is linked to another Oren account. Send /unlink first, then open your new link again.';
    return 'Linked. Write to me here like you would in Oren: ask about a stock, your portfolio or your agents. Send /help for commands.';
  }
}
