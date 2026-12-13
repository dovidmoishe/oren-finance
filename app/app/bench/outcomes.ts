import type { Line } from "./portfolio-chart";

// A partial month is included only through the chosen session. Equal weight
// and each submission are marked on the same dates, including idle sessions.
export function outcomes(
  line: Line,
  reference: Line,
  dates: string[],
  cost: number,
  day: number,
) {
  const run = line.runs[cost];
  const baseline = reference.runs[cost];
  const current = run[day];
  const months: {
    key: string;
    start: number;
    end: number;
    gain: number;
    relative: number;
  }[] = [];
  let worst = 0;
  for (let i = 0; i <= day; i++) {
    const key = dates[i].slice(0, 7);
    const prior = months.at(-1);
    const start = prior?.key === key ? prior.start : Math.max(0, i - 1);
    const gain = run[i][0] / run[start][0] - 1;
    const relative = gain - (baseline[i][0] / baseline[start][0] - 1);
    const month = { key, start, end: i, gain, relative };
    if (prior?.key === key) months[months.length - 1] = month;
    else months.push(month);
    worst = Math.max(worst, run[i][3]);
  }
  return {
    months,
    profitable: months.filter((m) => m.gain > 0).length,
    beaten: months.filter((m) => m.relative > 0).length,
    balance: current[0],
    profit: current[0] - run[0][0],
    relative: current[0] - baseline[day][0],
    drawdown: -worst / 10000,
    fees: current[1],
    fills: current[2],
  };
}
