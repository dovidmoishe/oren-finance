import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { RunFindingView } from '../../types/strategy-watch';
import { mergeProposal, StaleProposalError } from './run-proposal';
import { StrategyRunStore } from './strategy-runs.store';
import {
  FindingTransitionError,
  findingView,
  StrategyWatchStore,
} from './strategy-watch.store';

/**
 * What the user does with the Watcher's findings: read them, dismiss one, or
 * apply its proposed change. Applying goes through `setParams` and
 * `setLimits`, which check the change again against the run as it is now.
 */
@Injectable()
export class StrategyFindingsService {
  constructor(
    private readonly runs: StrategyRunStore,
    private readonly watch: StrategyWatchStore,
  ) {}

  async list(runId: string, ownerId: string): Promise<RunFindingView[]> {
    await this.runs.getRun(runId, ownerId);
    return this.watch.open(runId);
  }

  async dismiss(runId: string, findingId: string, ownerId: string) {
    await this.owned(runId, findingId, ownerId);
    return findingView(await this.move(findingId, 'dismissed'));
  }

  /**
   * Applies a finding's change in one transaction with the finding moving to
   * applied: the run and the finding are both locked, only the settings and
   * limits it proposed change, and each must still be what it was when the
   * proposal was made. Anything refused leaves the run as it was.
   */
  async apply(runId: string, findingId: string, ownerId: string) {
    const row = await this.runs.changeLocked(
      runId,
      ownerId,
      async (tx, run, write) => {
        const finding = await this.watch.lock(tx, findingId, runId);
        if (!finding) throw new NotFoundException('finding not found');
        if (finding.status !== 'open')
          throw new ConflictException('This finding is no longer open.');
        if (!finding.proposal)
          throw new BadRequestException('This finding has no change to apply.');
        let merged: ReturnType<typeof mergeProposal>;
        try {
          merged = mergeProposal(run, finding.proposal);
        } catch (e) {
          if (e instanceof StaleProposalError)
            throw new ConflictException(e.message);
          throw e;
        }
        const afterParams = merged.params
          ? await write.params(run, merged.params)
          : run;
        if (merged.limits) await write.limits(afterParams, merged.limits);
        return this.watch.transition(findingId, 'applied', tx);
      },
    );
    return findingView(row);
  }

  private async owned(runId: string, findingId: string, ownerId: string) {
    await this.runs.getRun(runId, ownerId);
    const finding = await this.watch.get(findingId, runId);
    if (!finding) throw new NotFoundException('finding not found');
    return finding;
  }

  private async move(findingId: string, to: 'dismissed') {
    try {
      return await this.watch.transition(findingId, to);
    } catch (e) {
      if (e instanceof FindingTransitionError)
        throw new ConflictException('This finding is no longer open.');
      throw e;
    }
  }
}
