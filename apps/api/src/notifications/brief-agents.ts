import type { AgentDebrief, DebriefAgent } from '../../types/agent-debrief';

/** One agent as the brief shows it: a linked name, a status line and what it did. */
export type BriefAgentEntry = {
  title: string;
  href: string;
  context: string;
  lines: string[];
};

const MODE = { paper: 'Paper', live: 'Live' } as const;

function context(agent: DebriefAgent) {
  const status =
    agent.status === 'ended'
      ? 'Ended'
      : agent.status === 'held'
        ? (agent.holdReasons[0] ?? 'Held')
        : 'Running';
  const waiting =
    agent.openFindings > 0
      ? `${agent.openFindings} ${agent.openFindings === 1 ? 'thing needs' : 'things need'} you`
      : '';
  return [MODE[agent.mode], status, waiting].filter(Boolean).join(' · ');
}

function lines(agent: DebriefAgent) {
  // The agent's own note says it all; the full record is one tap away.
  if (agent.note) return [agent.note];
  if (!agent.actions.length)
    return [agent.quiet ?? 'No trades and no decisions since the last brief.'];
  return [
    ...agent.actions.map((action) => action.text),
    ...(agent.omitted
      ? [`And ${agent.omitted} more in the agent’s activity.`]
      : []),
  ];
}

/** The "What your agents did" entries, from recorded run explanations only. */
export function briefAgentEntries(
  debrief: AgentDebrief | undefined,
  origin: string,
): BriefAgentEntry[] {
  return (debrief?.agents ?? []).map((agent) => ({
    title: agent.name,
    href: new URL(`/app/agents/${encodeURIComponent(agent.runId)}`, origin)
      .href,
    context: context(agent),
    lines: lines(agent),
  }));
}

/** The same section as plain text, for the text part of the email. */
export function briefAgentsText(entries: BriefAgentEntry[]) {
  if (!entries.length) return '';
  return [
    'What your agents did',
    ...entries.map((entry) =>
      [entry.context, entry.title, ...entry.lines, entry.href].join('\n'),
    ),
  ].join('\n\n');
}
