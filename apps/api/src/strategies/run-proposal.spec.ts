import { defaultLimits } from './limits';
import {
  buildRunProposal,
  mergeProposal,
  StaleProposalError,
} from './run-proposal';

const run = {
  id: 'r1',
  name: 'Trend',
  assets: ['NVDA'],
  params: { days: 80 },
  paramsSchema: {
    days: {
      type: 'integer' as const,
      label: 'Average length',
      min: 20,
      max: 250,
      default: 50,
    },
  },
  limits: defaultLimits(['NVDA']),
};

describe('mergeProposal', () => {
  const proposal = buildRunProposal(run, {
    params: { days: 50 },
    limits: { maxPositionPct: 60 },
    reason: 'x',
  })!;

  it('records exactly the limits that change', () => {
    expect(proposal.limitChanges).toEqual([
      { field: 'maxPositionPct', from: run.limits.maxPositionPct, to: 60 },
    ]);
  });

  it('lays only the proposed changes on the run as it is now', () => {
    const now = {
      params: { days: 80 },
      limits: { ...run.limits, maxOrderUsd: 77 },
    };
    const merged = mergeProposal(now, proposal);
    expect(merged.params).toEqual({ days: 50 });
    expect(merged.limits).toMatchObject({
      maxPositionPct: 60,
      maxOrderUsd: 77,
    });
  });

  it('refuses when a proposed setting or limit has changed since', () => {
    expect(() =>
      mergeProposal({ params: { days: 100 }, limits: run.limits }, proposal),
    ).toThrow(StaleProposalError);
    expect(() =>
      mergeProposal(
        { params: run.params, limits: { ...run.limits, maxPositionPct: 40 } },
        proposal,
      ),
    ).toThrow(StaleProposalError);
  });

  it('refuses a limits proposal without its recorded changes', () => {
    expect(() =>
      mergeProposal(run, { ...proposal, limitChanges: undefined }),
    ).toThrow(StaleProposalError);
  });
});
