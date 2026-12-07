import {
  assertTransition,
  defineStateMachine,
  IllegalTransitionError,
} from './transition';
import { delegatedExecutionStates } from '../../mcp-auth/trade-states';

type Light = 'red' | 'green' | 'amber' | 'off';
const lights = defineStateMachine<Light>('light', {
  red: ['green', 'off'],
  green: ['amber', 'off'],
  amber: ['red', 'off'],
  off: [],
});

describe('state machine definitions', () => {
  it('lists the sources that may move to each state', () => {
    expect(lights.allowedFrom('green')).toEqual(['red']);
    expect([...lights.allowedFrom('off')].sort()).toEqual([
      'amber',
      'green',
      'red',
    ]);
    expect(lights.isFinal('off')).toBe(true);
    expect(lights.isFinal('red')).toBe(false);
  });

  it('rejects moves the machine does not list', () => {
    expect(() => assertTransition(lights, 'red', 'amber')).toThrow(
      IllegalTransitionError,
    );
    expect(() => assertTransition(lights, 'off', 'red')).toThrow(
      'light: off -> red is not allowed',
    );
    expect(() => assertTransition(lights, 'amber', 'red')).not.toThrow();
  });

  it('refuses an unknown target when defined', () => {
    expect(() =>
      defineStateMachine<'a' | 'b'>('broken', {
        a: ['c' as 'b'],
        b: [],
      }),
    ).toThrow('unknown target state c');
  });

  it('never lets a delegated execution leave confirmed or failed', () => {
    for (const final of ['confirmed', 'failed'] as const) {
      expect(delegatedExecutionStates.isFinal(final)).toBe(true);
      for (const to of delegatedExecutionStates.states)
        expect(delegatedExecutionStates.canTransition(final, to)).toBe(false);
    }
    // The regression the race used to cause.
    expect(
      delegatedExecutionStates.canTransition('confirmed', 'broadcast'),
    ).toBe(false);
    expect(delegatedExecutionStates.allowedFrom('broadcast')).not.toContain(
      'confirmed',
    );
  });
});
