import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategiesEnabledFor } from '../strategies/enabled';
import { explainHolds } from '../strategies/holds';
import { StrategyRunStore } from '../strategies/strategy-runs.store';
import { COPY } from './commands/telegram-copy';

type ListedRun = Awaited<ReturnType<StrategyRunStore['listRuns']>>[number];

/** What a name matched among the owner's agents. Pure. */
export type AgentMatch<T> =
  { kind: 'one'; agent: T } | { kind: 'none' } | { kind: 'many'; agents: T[] };

const normalize = (name: string) =>
  name.replace(/\s+/g, ' ').trim().toLowerCase();

/** The agents whose name equals `query`, ignoring case and extra spaces. Pure. */
export function matchAgents<T extends { name: string }>(
  agents: readonly T[],
  query: string,
): AgentMatch<T> {
  const wanted = normalize(query);
  const found = wanted
    ? agents.filter((a) => normalize(a.name) === wanted)
    : [];
  if (found.length === 1) return { kind: 'one', agent: found[0] };
  return found.length ? { kind: 'many', agents: found } : { kind: 'none' };
}

/** One line per agent: name, paper or live, status and what it did last. Pure. */
export function describeAgent(run: ListedRun): string {
  const status =
    run.status === 'held'
      ? `on hold (${run.holdReasons.join('; ')})`
      : run.status;
  const head = `${run.name} · ${run.mode} · ${status}`;
  return run.latest ? `${head}\n${run.latest.explanation}` : head;
}

/**
 * The owner's agents from a Telegram chat. Every call takes the owner from
 * the chat's link and goes through the same store calls, hold kind and
 * strategy access check as the web app's pause and resume.
 */
@Injectable()
export class TelegramAgents {
  constructor(
    private readonly runs: StrategyRunStore,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** The owner's agents that have not ended, or null when agents are off for them. */
  async list(ownerId: string): Promise<ListedRun[] | null> {
    if (!strategiesEnabledFor(this.env, ownerId)) return null;
    return (await this.runs.listRuns(ownerId)).filter(
      (r) => r.status !== 'ended',
    );
  }

  /** Pauses the owner's agent with this name, and says what happened. */
  pause(ownerId: string, name: string): Promise<string> {
    return this.withAgent(ownerId, name, async (run) => {
      await this.runs.hold(run.id, 'user', 'paused by you', ownerId);
      return `Paused ${run.name}. It places no orders until you send /resume ${run.name}.`;
    });
  }

  /** Lifts the owner's pause on the agent with this name. Other holds stay. */
  resume(ownerId: string, name: string): Promise<string> {
    return this.withAgent(ownerId, name, async (run) => {
      const after = await this.runs.lift(run.id, 'user', 'user', ownerId);
      return after.holds.length
        ? `Lifted your pause on ${run.name}. It is still on hold: ${explainHolds(after.holds).join('; ')}.`
        : `Resumed ${run.name}. It runs again at its next step.`;
    });
  }

  private async withAgent(
    ownerId: string,
    name: string,
    act: (run: ListedRun) => Promise<string>,
  ): Promise<string> {
    if (!name)
      return 'Which agent? Send the name after the command, as /agents shows it.';
    const agents = await this.list(ownerId);
    if (!agents) return COPY.agentsOff;
    const match = matchAgents(agents, name);
    if (match.kind === 'none')
      return `You have no agent called “${name}”. Send /agents to see their names.`;
    if (match.kind === 'many')
      return `${match.agents.length} of your agents are called “${name}”. Rename one in Oren, then try again.`;
    return act(match.agent);
  }
}
