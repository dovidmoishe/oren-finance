import type { DebriefAgent } from '../../types/agent-debrief';
import { agentNoteProblem } from './agent-note-check';

const agent: DebriefAgent = {
  runId: 'run-1',
  name: 'Steady Nasdaq',
  mode: 'paper',
  status: 'running',
  holdReasons: [],
  actions: [
    {
      at: '2026-12-18T20:58:00.000Z',
      kind: 'fill',
      text: 'Sold $250 of QQQ: it closed below its 200-day average (612.40 vs 618.90). It buys back after a close above it.',
    },
  ],
  omitted: 0,
  quiet: null,
  openFindings: 0,
  note: null,
  noteModel: 'template',
};

describe('agentNoteProblem', () => {
  // Catches a guard that lets through a note the facts support, which would
  // silently send everyone the template.
  it('passes a first-person note built from the facts', () => {
    expect(
      agentNoteProblem(
        'I sold $250 of QQQ on paper last night: it closed at 612.40, under its 200-day average of 618.90. I buy back after a close above it.',
        agent,
      ),
    ).toBeNull();
  });

  // Catches the no-returns rule switching off because the facts happen to
  // contain the word, here in the agent's own name.
  it('refuses a return claim even when the agent is named for returns', () => {
    expect(
      agentNoteProblem('I sold QQQ on paper and locked in a profit.', {
        ...agent,
        name: 'Steady Returns and Profit',
      }),
    ).toBe('forbidden claim');
  });

  // Each case is a way a model could mislead someone about their money.
  it.each([
    ['an invented price', 'I sold QQQ on paper at 640.10 as it slid.'],
    ['an invented ticker', 'I sold QQQ on paper and moved toward NVDA.'],
    ['a return claim', 'Selling QQQ on paper locked in a nice profit.'],
    ['a prediction', 'QQQ on paper will recover soon, so I wait.'],
    ['advice', 'You should add more cash before the open.'],
    ['a paper trade passed off as real', 'I sold $250 of QQQ last night.'],
    ['markdown', 'I sold **QQQ** on paper.'],
    ['a link', 'I sold QQQ on paper, see https://example.com'],
  ])('refuses %s', (_, note) => {
    expect(agentNoteProblem(note, agent)).not.toBeNull();
  });
});
