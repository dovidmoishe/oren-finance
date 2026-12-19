import { Injectable } from '@nestjs/common';
import { describeAgent, TelegramAgents } from '../telegram-agents';
import type {
  TelegramCommand,
  TelegramCommandContext,
} from './telegram-command';
import { COPY } from './telegram-copy';

/** `/agents`: the linked account's agents that have not ended. */
@Injectable()
export class AgentsCommand implements TelegramCommand {
  readonly name = 'agents';
  readonly summary = 'List your agents';
  readonly needsLink = true;

  constructor(private readonly agents: TelegramAgents) {}

  async run({ link }: TelegramCommandContext) {
    // needsLink: the registry never runs this without one.
    const agents = await this.agents.list(link!.userId);
    if (!agents) return COPY.agentsOff;
    if (!agents.length) return 'You have no agents running. Start one in Oren.';
    return agents.map(describeAgent).join('\n\n');
  }
}
