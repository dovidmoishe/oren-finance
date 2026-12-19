import type { AgentDebrief } from '../../types/agent-debrief';
import { renderBriefEmail } from './brief-email';

const settings = 'https://oren.finance/app/settings';
const stop = 'https://oren.finance/unsubscribe/x';

const agents: AgentDebrief = {
  since: '2026-12-18T12:00:00.000Z',
  until: '2026-12-19T12:00:00.000Z',
  agents: [
    {
      runId: 'run-1',
      name: 'Dip <b>buyer</b>',
      mode: 'paper',
      status: 'held',
      holdReasons: ['Waiting for the market: closed until 9:30'],
      actions: [
        {
          at: '2026-12-18T15:00:00.000Z',
          kind: 'skip',
          text: 'Skipped QQQ: the spread was above the cap <script>.',
        },
      ],
      omitted: 2,
      quiet: null,
      openFindings: 1,
      note: null,
      noteModel: 'template',
    },
  ],
};

describe('morning brief agent section', () => {
  // Catches an agent-only user getting a brief with no agent section, recorded
  // text injected into the HTML unescaped, or a missing link to the agent.
  it('shows what each agent did, escaped and linked, in both parts', () => {
    const email = renderBriefEmail(
      { date: '2026-12-19', moves: [], stories: [], agents },
      settings,
      stop,
    );
    expect(email.text).toContain('What your agents did');
    expect(email.text).toContain(
      'Paper · Waiting for the market: closed until 9:30 · 1 thing needs you',
    );
    expect(email.text).toContain(
      'Skipped QQQ: the spread was above the cap <script>.',
    );
    expect(email.text).toContain('And 2 more in the agent’s activity.');
    expect(email.text).toContain(
      'Here’s what your agents did since the last brief.',
    );
    expect(email.html).toContain('https://oren.finance/app/agents/run-1');
    expect(email.html).toContain('Dip &lt;b&gt;buyer&lt;/b&gt;');
    expect(email.html).not.toContain('<script>');
  });

  // Catches the agent's note being buried under, or doubled with, the record.
  it('lets the agent speak in its own note when it wrote one', () => {
    const note = 'I passed on QQQ on paper: the spread was over your cap.';
    const email = renderBriefEmail(
      {
        date: '2026-12-19',
        moves: [],
        stories: [],
        agents: {
          ...agents,
          agents: [{ ...agents.agents[0], note, noteModel: 'test-model' }],
        },
      },
      settings,
      stop,
    );
    expect(email.text).toContain(note);
    expect(email.text).not.toContain('Skipped QQQ');
  });

  // Catches the section rendering empty for users without agents.
  it('leaves the section out when there are no agents', () => {
    const email = renderBriefEmail(
      { date: '2026-12-19', moves: [], stories: [] },
      settings,
      stop,
    );
    expect(email.text).not.toContain('What your agents did');
  });
});
