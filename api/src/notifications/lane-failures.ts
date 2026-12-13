import {
  isReportedFailureCount,
  reportError,
  type ReportContext,
} from '../common/error-reporting/error-reporting';

type Report = (error: unknown, context: ReportContext) => void;

/**
 * Reports BullMQ jobs that fail outside the processor's own catch: price
 * scans, claims and retries. A lane that keeps failing (a scan runs every
 * minute) reports on its 1st, 3rd and 10th failure in a row, then every
 * 100th, and a completed job starts the count again.
 */
export class LaneFailureReporter {
  private readonly streaks = new Map<string, number>();

  constructor(private readonly report: Report = reportError) {}

  failed(lane: string, error: unknown): void {
    const consecutiveFailures = (this.streaks.get(lane) ?? 0) + 1;
    this.streaks.set(lane, consecutiveFailures);
    if (!isReportedFailureCount(consecutiveFailures)) return;
    const name = error instanceof Error ? error.name : 'NonError';
    this.report(error, {
      source: 'notification',
      tags: { lane, phase: 'processor', consecutiveFailures },
      fingerprint: ['notification', lane, 'processor', name],
    });
  }

  completed(lane: string): void {
    this.streaks.delete(lane);
  }
}
