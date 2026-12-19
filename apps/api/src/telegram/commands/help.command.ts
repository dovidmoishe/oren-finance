import { Injectable } from '@nestjs/common';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';

/** `/help`: the commands this bot knows. */
@Injectable()
export class HelpCommand implements TelegramCommand {
  readonly name = 'help';
  readonly summary = 'Show these commands';
  readonly needsLink = false;

  run({ commands }: TelegramCommandContext) {
    const lines = commands
      .filter((c) => c.summary)
      .map((c) => `/${c.name} – ${c.summary}`);
    return Promise.resolve(
      [
        'Write to me like you would in Oren: ask about a stock, your portfolio or your agents.',
        '',
        ...lines,
      ].join('\n'),
    );
  }
}
