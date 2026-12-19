import { Injectable } from '@nestjs/common';
import { StrategyDebriefRepository } from '../strategies/debrief.repository';
import { AgentNoteWriter } from './agent-notes';

/** What the user's agents did in a window, each with a note in its own voice. */
@Injectable()
export class AgentDebriefService {
  constructor(
    private readonly runs: StrategyDebriefRepository,
    private readonly notes: AgentNoteWriter,
  ) {}

  async forOwner(ownerId: string, since: Date, until: Date) {
    const debrief = await this.runs.forOwner(ownerId, since, until);
    return debrief.agents.length ? this.notes.withNotes(debrief) : debrief;
  }
}
