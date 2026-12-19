import { Injectable } from '@nestjs/common';
import { TelegramAgents } from '../telegram-agents';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';

/** `/resume <name>`: lifts your pause on one of the linked account's agents. */
@Injectable()
export class ResumeCommand implements TelegramCommand {
  readonly name = 'resume';
  readonly summary = 'Resume a paused agent: /resume <name>';
  readonly needsLink = true;

  constructor(private readonly agents: TelegramAgents) {}

  run({ link, args }: TelegramCommandContext) {
    // needsLink: the registry never runs this without one.
    return this.agents.resume(link!.userId, args);
  }
}
