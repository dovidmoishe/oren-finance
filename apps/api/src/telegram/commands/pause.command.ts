import { Injectable } from '@nestjs/common';
import { TelegramAgents } from '../telegram-agents';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';

/** `/pause <name>`: pauses one of the linked account's agents. */
@Injectable()
export class PauseCommand implements TelegramCommand {
  readonly name = 'pause';
  readonly summary = 'Pause an agent: /pause <name>';
  readonly needsLink = true;

  constructor(private readonly agents: TelegramAgents) {}

  run({ link, args }: TelegramCommandContext) {
    // needsLink: the registry never runs this without one.
    return this.agents.pause(link!.userId, args);
  }
}
