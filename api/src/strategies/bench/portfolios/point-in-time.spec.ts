import { syntheticDataset } from './synthetic';
import { leakageChecks } from './point-in-time';

describe('leakage checks', () => {
  it('report a missing trap as not exercised instead of passing it', () => {
    const ds = syntheticDataset({ sessions: 400 });
    ds.news = [];
    ds.revisions = [];
    ds.splits = [];
    const byId = Object.fromEntries(leakageChecks(ds).map((c) => [c.id, c]));
    for (const id of [
      'news_by_first_seen',
      'revised_candles_first_print',
      'splits_adjust_when_announced',
    ]) {
      expect(byId[id].pass).toBe(false);
      expect(byId[id].detail).toMatch(/^not exercised/);
    }
    expect(byId.delisted_assets_stay_in_past_universe.pass).toBe(true);
  });
});
