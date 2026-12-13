import type { ReportContext } from '../common/error-reporting/error-reporting';
import { LaneFailureReporter } from './lane-failures';

describe('LaneFailureReporter', () => {
  // Catches: a price scan failing every minute going unreported, flooding
  // the Sentry quota, or one lane's recovery hiding another lane's outage.
  it('reports each lane on failures 1, 3 and 10 in a row and restarts after a completed job', () => {
    const reports: ReportContext[] = [];
    const lanes = new LaneFailureReporter((_error, context) =>
      reports.push(context),
    );
    const failures = (lane: string) =>
      reports
        .filter((report) => report.tags?.lane === lane)
        .map((report) => report.tags?.consecutiveFailures);

    for (let i = 0; i < 12; i += 1) {
      lanes.failed('price-scan', new RangeError('scan failed'));
    }
    lanes.failed('brief', new TypeError('claim failed'));
    lanes.completed('brief');
    lanes.failed('price-scan', new RangeError('scan failed'));
    lanes.completed('price-scan');
    lanes.failed('price-scan', new RangeError('scan failed'));

    expect(failures('price-scan')).toEqual([1, 3, 10, 1]);
    expect(failures('brief')).toEqual([1]);
    expect(reports[0]).toMatchObject({
      source: 'notification',
      fingerprint: ['notification', 'price-scan', 'processor', 'RangeError'],
    });
  });
});
