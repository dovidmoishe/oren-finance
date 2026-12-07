import {
  assertTransition,
  IllegalTransitionError,
} from '../common/state/transition';
import {
  approvalStates,
  executionStates,
  limitOrderStates,
} from './execution-states';

describe('execution module state machines', () => {
  it.each([
    ['awaiting_signature', 'submitted'],
    ['awaiting_signature', 'confirmed'],
    ['submitted', 'confirmed'],
    ['submitted', 'failed'],
    ['confirming', 'confirmed'],
  ] as const)('execution %s -> %s is allowed', (from, to) => {
    expect(executionStates.canTransition(from, to)).toBe(true);
  });

  it.each([
    ['confirmed', 'submitted'],
    ['confirmed', 'failed'],
    ['failed', 'confirmed'],
    ['submitted', 'awaiting_signature'],
  ] as const)('execution %s -> %s is rejected', (from, to) => {
    expect(() => assertTransition(executionStates, from, to)).toThrow(
      IllegalTransitionError,
    );
  });

  it('never reopens a closed limit order', () => {
    for (const closed of ['filled', 'cancelled', 'expired', 'failed'] as const)
      expect(limitOrderStates.canTransition(closed, 'open')).toBe(false);
    expect(limitOrderStates.allowedFrom('cancelled')).toEqual([
      'awaiting_signature',
      'open',
    ]);
  });

  it('covers every approval move the approval service makes', () => {
    const moves = [
      ['prepared', 'signing'],
      ['prepared', 'failed'],
      ['signing', 'signed'],
      ['signing', 'submitted'],
      ['signing', 'failed'],
      ['signed', 'submitted'],
      ['signed', 'confirmed'],
      ['signed', 'failed'],
      ['submitted', 'confirmed'],
      ['submitted', 'failed'],
    ] as const;
    for (const [from, to] of moves)
      expect(approvalStates.canTransition(from, to)).toBe(true);
  });

  it('keeps confirmed and failed approvals final', () => {
    expect(approvalStates.isFinal('confirmed')).toBe(true);
    expect(approvalStates.isFinal('failed')).toBe(true);
    expect(approvalStates.allowedFrom('prepared')).toEqual([]);
    expect(approvalStates.canTransition('confirmed', 'failed')).toBe(false);
  });
});
