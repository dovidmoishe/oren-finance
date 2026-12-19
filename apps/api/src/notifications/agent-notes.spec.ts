import type { AgentDebrief, DebriefAgent } from '../../types/agent-debrief';
import type { OpenAIClient } from '../agent/openai.provider';
import type { AppEnv } from '../config/env.schema';
import { AgentNoteWriter } from './agent-notes';

const agent = (name: string): DebriefAgent => ({
  runId: `run-${name}`,
  name,
  mode: 'paper',
  status: 'running',
  holdReasons: [],
  actions: [],
  omitted: 0,
  quiet: 'Held SPY: above its 10-month average (601.20 vs 574.80).',
  openFindings: 0,
  note: null,
  noteModel: 'template',
});

const debrief: AgentDebrief = {
  since: '2026-12-18T07:00:00.000Z',
  until: '2026-12-19T07:00:00.000Z',
  agents: [agent('Grounded'), agent('Inventive'), agent('Broken')],
};

/** The OpenAI edge: answers per agent name, as the network would. */
function client(answers: Record<string, string | Error>): OpenAIClient {
  const create = (body: { input: string }) => {
    const { name } = JSON.parse(body.input) as { name: string };
    const answer = answers[name];
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve({ status: 'completed', output_text: answer });
  };
  // Only `responses.create` is reached; the cast keeps the fake to that edge.
  return { responses: { create } } as unknown as OpenAIClient;
}

const env = { OPENAI_MODEL: 'test-model' } as AppEnv;

describe('AgentNoteWriter', () => {
  // Catches an invented number or a provider failure reaching the email
  // instead of falling back to the agent's recorded lines.
  it('keeps checked notes and drops the rest, agent by agent', async () => {
    const writer = new AgentNoteWriter(
      client({
        Grounded:
          'I held SPY overnight. It sits at 601.20, above its 10-month average of 574.80, so my rule says stay in.',
        Inventive: 'I held SPY; it should climb past 650 by Friday.',
        Broken: new Error('upstream'),
      }),
      env,
    );
    const { agents } = await writer.withNotes(debrief);
    expect(agents.map((a) => [a.name, a.noteModel, a.note !== null])).toEqual([
      ['Grounded', 'test-model', true],
      ['Inventive', 'template', false],
      ['Broken', 'template', false],
    ]);
  });
});
