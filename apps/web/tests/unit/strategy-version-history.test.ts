import { describe, expect, it } from "vitest";
import { parseVersionHistory } from "@/lib/strategies";

describe("parseVersionHistory", () => {
  it("keeps each period next to holding and the latest targets", () => {
    const history = parseVersionHistory({
      periods: [
        { label: "Full", from: "2000-01-01", to: "2026-11-27", strategy: { cagrPct: 19.7, maxDrawdownPct: 55.3, returnPct: 1 }, buyAndHold: { cagrPct: 26.3, maxDrawdownPct: 80.1 } },
        { label: "2000–2007", from: "2000-01-01", to: "2008-01-01", strategy: null, buyAndHold: { cagrPct: 20.3, maxDrawdownPct: 80.1 } },
      ],
      latest: { at: "2026-11-25T19:00:00.000Z", targets: { NVDA: 0.375, SPCX: 0.375, AAPL: 0 }, checks: [] },
    });
    expect(history?.periods).toEqual([
      { label: "Full", from: "2000-01-01", to: "2026-11-27", strategy: { cagrPct: 19.7, maxDrawdownPct: 55.3 }, buyAndHold: { cagrPct: 26.3, maxDrawdownPct: 80.1 } },
      { label: "2000–2007", from: "2000-01-01", to: "2008-01-01", strategy: null, buyAndHold: { cagrPct: 20.3, maxDrawdownPct: 80.1 } },
    ]);
    expect(history?.latest).toEqual({ at: "2026-11-25T19:00:00.000Z", targets: { NVDA: 0.375, SPCX: 0.375 } });
  });

  it("skips malformed parts instead of trusting them", () => {
    expect(parseVersionHistory(null)).toBeNull();
    expect(parseVersionHistory({ periods: [{ label: 3 }, "x"], latest: { at: 1, targets: {} } })).toEqual({ periods: [], latest: null });
    expect(parseVersionHistory({ periods: [{ label: "Full", from: "a", to: "b", strategy: { cagrPct: "19" } }] })?.periods[0].strategy).toBeNull();
  });
});
