import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { RunFindingView } from '../../types/strategy-watch';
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

  async apply(runId: string, findingId: string, ownerId: string) {
    const finding = await this.owned(runId, findingId, ownerId);
    if (finding.status !== 'open')
      throw new ConflictException('This finding is no longer open.');
    const proposal = finding.proposal;
    if (!proposal)
      throw new BadRequestException('This finding has no change to apply.');
    // Each write checks the change against the run as it is now, and is a no-op when nothing differs.
    if (proposal.nextParams)
      await this.runs.setParams(runId, ownerId, proposal.nextParams);
    if (proposal.nextLimits)
      await this.runs.setLimits(runId, ownerId, proposal.nextLimits);
    return findingView(await this.move(findingId, 'applied'));
  }

  private async owned(runId: string, findingId: string, ownerId: string) {
    await this.runs.getRun(runId, ownerId);
    const finding = await this.watch.get(findingId, runId);
    if (!finding) throw new NotFoundException('finding not found');
    return finding;
  }

  private async move(findingId: string, to: 'dismissed' | 'applied') {
    try {
      return await this.watch.transition(findingId, to);
    } catch (e) {
      if (e instanceof FindingTransitionError)
        throw new ConflictException('This finding is no longer open.');
      throw e;
    }
  }
}
