import {
  parseUiAmount,
  positiveUiNumberToRaw,
  rawToUiNumber,
  uiNumberToRaw,
} from '../../common/amount';
export const BENCH_FEES: readonly number[] = [0, 10];
export type Weights = Record<string, number>;
const unit = 1000000n;
const capital: bigint = parseUiAmount('10000', 6);
const usd = (n: bigint) => rawToUiNumber(n, 6);
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
export function replay(marks: Weights[], signals: Weights[], bps: number) {
  if (!BENCH_FEES.includes(bps) || marks.length !== signals.length)
    throw new Error('Invalid run');
  const symbols = Object.keys(marks[0]);
  let cash = capital,
    cost = 0n,
    fills = 0,
    high = capital;
  const units = symbols.map(() => 0n);
  const fee = (value: bigint) => (value * BigInt(bps) + 9999n) / 10000n;
  const points = marks.map((bar, i) => {
    const prices = symbols.map((t) => positiveUiNumberToRaw(bar[t], 6));
    const holdings = () => units.map((q, j) => (q * prices[j]) / unit);
    const before = holdings();
    const equity = sum(before) + cash;
    const previous = signals[i - 1] ?? {};
    const deltas = symbols.map(
      (t, j) =>
        (equity * uiNumberToRaw(previous[t] ?? 0, 6, 'floor')) / prices[j] -
        units[j],
    );
    // Sell first. Scale buys proportionally when fees would exceed cash.
    deltas.forEach((delta, j) => {
      if (delta >= 0n) return;
      const proceeds = (-delta * prices[j]) / unit;
      const charge = fee(proceeds);
      units[j] += delta;
      cash += proceeds - charge;
      cost += charge;
      fills++;
    });
    const buys = deltas.map((d, j) =>
      d > 0n ? (d * prices[j] + unit - 1n) / unit : 0n,
    );
    const needed = sum(buys.map((b) => b + fee(b)));
    const cashAtOpen = cash;
    deltas.forEach((d, j) => {
      if (d <= 0n) return;
      const qty = needed <= cashAtOpen ? d : (d * cashAtOpen) / needed;
      if (qty === 0n) return;
      const value = (qty * prices[j] + unit - 1n) / unit;
      const charge = fee(value);
      if (value + charge > cash) return;
      units[j] += qty;
      cash -= value + charge;
      cost += charge;
      fills++;
    });
    const after = holdings();
    const total = sum(after) + cash;
    if (cash < 0n || units.some((q) => q < 0n))
      throw new Error('Negative balance');
    if (total > high) high = total;
    return [
      usd(total),
      usd(cost),
      fills,
      Number(((high - total) * 10000n) / high),
      ...after.map((v) => Number((v * 10000n) / total)),
    ];
  });
  return points;
}
