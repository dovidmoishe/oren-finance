import { matchAgents } from './telegram-agents';
import { parseCommand } from './telegram-bot.service';

// The Privy SDK is ESM-only; the wallet lookup is faked where a test needs it.
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('matchAgents', () => {
  const agents = [
    { id: 'a', name: 'Steady QQQ' },
    { id: 'b', name: 'Night owl' },
    { id: 'c', name: 'night  OWL' },
  ];

  it('matches a name exactly, ignoring case and extra spaces', () => {
    expect(matchAgents(agents, '  steady qqq ')).toEqual({
      kind: 'one',
      agent: agents[0],
    });
    // A prefix is not a match: "/pause Steady" must not pick "Steady QQQ".
    expect(matchAgents(agents, 'Steady')).toEqual({ kind: 'none' });
    expect(matchAgents(agents, '')).toEqual({ kind: 'none' });
    expect(matchAgents(agents, 'NIGHT OWL')).toEqual({
      kind: 'many',
      agents: [agents[1], agents[2]],
    });
  });
});

describe('parseCommand', () => {
  it('reads the command, drops the bot mention and keeps the rest as args', () => {
    expect(parseCommand('/Pause@OrenBot  Steady QQQ ')).toEqual({
      name: 'pause',
      args: 'Steady QQQ',
    });
    expect(parseCommand('/agents')).toEqual({ name: 'agents', args: '' });
    expect(parseCommand('pause Steady')).toBeNull();
  });
});
