import { DEBRIEF_ACTIONS_PER_AGENT } from '../../types/agent-debrief';
import {
  buildAgentDebrief,
  type DebriefEventRow,
  type DebriefRunRow,
} from './debrief';

const since = new Date('2026-12-18T12:00:00Z');
const until = new Date('2026-12-19T12:00:00Z');
const hour = (h: number) => new Date(since.getTime() + h * 3_600_000);

const run = (over: Partial<DebriefRunRow> = {}): DebriefRunRow => ({
  id: 'run-a',
  name: 'Dip buyer',
  mode: 'paper',
  holds: [],
  endedAt: null,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  openFindings: 0,
  latestDecision: null,
  ...over,
});

let nextId = 1;
const event = (
  type: string,
  at: Date,
  explanation: string,
  runId = 'run-a',
): DebriefEventRow => ({ id: nextId++, runId, at, type, explanation });

describe('buildAgentDebrief', () => {
  // Catches an off-by-one window that repeats yesterday's trades or today's
  // next-brief trades, or that lets bookkeeping events into the email.
  it('reports only actions inside [since, until), newest first', () => {
    const { agents } = buildAgentDebrief(
      [run()],
      [
        event('fill', new Date(since.getTime() - 1), 'Before the window.'),
        event('fill', since, 'Bought QQQ at the window start.'),
        event('summary', hour(2), 'Bookkeeping, not an action.'),
        event('skip', hour(3), 'Skipped QQQ: the spread was above the cap.'),
        event('fill', until, 'At the next brief.'),
      ],
      since,
      until,
    );
    expect(agents[0].actions.map((a) => a.text)).toEqual([
      'Skipped QQQ: the spread was above the cap.',
      'Bought QQQ at the window start.',
    ]);
  });

  // Catches a busy agent flooding the email, or the overflow count going missing.
  it('caps actions per agent and counts the rest', () => {
    const many = Array.from({ length: DEBRIEF_ACTIONS_PER_AGENT + 3 }, (_, i) =>
      event('fill', hour(i + 1), `Fill ${i + 1}`),
    );
    const [agent] = buildAgentDebrief([run()], many, since, until).agents;
    expect(agent.actions).toHaveLength(DEBRIEF_ACTIONS_PER_AGENT);
    expect(agent.actions[0].text).toBe(`Fill ${DEBRIEF_ACTIONS_PER_AGENT + 3}`);
    expect(agent.omitted).toBe(3);
  });

  // Catches an agent that held all day, with no change recorded, showing as
  // "no decisions" instead of why it held; and a quiet line shown beside trades.
  it('gives a quiet agent where it stands, and an active one no quiet line', () => {
    const standing = {
      targets: { QQQ: 1 },
      checks: [
        {
          id: 'above',
          label: 'QQQ above its 200-day average',
          value: 650.99,
          threshold: 612.4,
          pass: true,
        },
      ],
    };
    const { agents } = buildAgentDebrief(
      [
        run({ latestDecision: standing }),
        run({ id: 'quiet', name: 'Steady', latestDecision: standing }),
      ],
      [event('fill', hour(2), 'Bought $250 of QQQ.')],
      since,
      until,
    );
    const byName = Object.fromEntries(agents.map((a) => [a.name, a]));
    expect(byName.Steady.quiet).toBe(
      'Holding QQQ 100%. Met: QQQ above its 200-day average (650.99 vs 612.4).',
    );
    expect(byName['Dip buyer'].quiet).toBeNull();
    // The agent that traded comes first.
    expect(agents[0].name).toBe('Dip buyer');
  });

  // Catches agents that ended before the window or started after it
  // appearing in the brief, and a held agent without its reason.
  it('includes runs live during the window, with hold reasons', () => {
    const { agents } = buildAgentDebrief(
      [
        run({ id: 'gone', name: 'Gone', endedAt: hour(-2) }),
        run({ id: 'future', name: 'Future', createdAt: until }),
        run({ id: 'ended', name: 'Ended today', endedAt: hour(3) }),
        run({
          id: 'held',
          name: 'Paused one',
          holds: [
            {
              kind: 'user',
              cause: 'you paused it',
              since: hour(1).toISOString(),
            },
          ],
        }),
      ],
      [],
      since,
      until,
    );
    expect(agents.map((a) => [a.name, a.status])).toEqual([
      ['Ended today', 'ended'],
      ['Paused one', 'held'],
    ]);
    expect(agents[1].holdReasons).toEqual(['Paused: you paused it']);
  });
});
