export interface HolderObservation {
  fetchedAt: number;
  count: number | null;
  growth30dPct: number | null;
  whaleNetFlowPct: number | null;
  investorTop10Pct: number | null;
}

const DAY = 86400000;
// Sessions are UTC midnights. Never attribute same-day or late backfills to earlier sessions.
export function alignHolders(sessions: number[], history: HolderObservation[]) {
  const points = [...history].sort((a, b) => a.fetchedAt - b.fetchedAt);
  let i = 0;
  const aligned = sessions.map((session) => {
    while (i < points.length && points[i].fetchedAt < session) i++;
    const point = points[i - 1];
    return point && session - point.fetchedAt <= 2 * DAY ? point : null;
  });
  return {
    count: aligned.map((p) => p?.count ?? null),
    growth30dPct: aligned.map((p) => p?.growth30dPct ?? null),
    whaleNetFlowPct: aligned.map((p) => p?.whaleNetFlowPct ?? null),
    investorTop10Pct: aligned.map((p) => p?.investorTop10Pct ?? null),
  };
}
