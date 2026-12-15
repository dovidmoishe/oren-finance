import { createHash } from 'node:crypto';
import { positiveUiNumberToRaw, parseUiAmount } from '../../common/amount';
import { isNyseTradingDay } from '../../paper/market-data';
import { BENCH_FEES } from '../historical/portfolio';
import season from './season.json';
import { brief, rule } from './rules';

const DAY = 86400000;
const SCALE = 1000000n;
const initial = parseUiAmount('10000', 6);
const entries = season.entries.map(({ id, choice }) => ({
  id,
  choice: rule.parse(choice),
}));
if (
  season.brief !== brief ||
  JSON.stringify(season.assumedCostBps) !== JSON.stringify(BENCH_FEES) ||
  new Set(entries.map((e) => e.id)).size !== entries.length
)
  throw new Error('Invalid season');
export const seasonId = createHash('sha256')
  .update(JSON.stringify(season))
  .digest('hex');
type Account = {
  id: string;
  cash: string;
  units: string;
  equity: string;
  target: number;
  fee: string;
};
export type Frame = {
  session: number;
  recorded: number;
  price: string;
  accounts: Account[];
  withFees: Account[];
};
function previous(day: number) {
  do {
    day -= DAY;
  } while (!isNyseTradingDay(day));
  return day;
}
export function latestSession(now: number) {
  return previous(Math.floor(now / DAY) * DAY);
}
function target(choice: (typeof entries)[number]['choice'], prices: bigint[]) {
  const { signal, days, thresholdBps, allocationPct } = choice;
  const last = prices[0];
  const base =
    signal === 'momentum'
      ? prices[days]
      : prices.slice(0, days).reduce((a, b) => a + b);
  const current = signal === 'momentum' ? last : last * BigInt(days);
  const delta = signal === 'dip' ? base - current : current - base;
  return delta * 10000n > base * BigInt(thresholdBps) ? allocationPct : 0;
}
// Units and USD use six decimals. Round simulated charges up to a micro-dollar.
function settle(
  old: Account | undefined,
  price: bigint,
  execute: boolean,
  bps: bigint,
) {
  let cash = old ? BigInt(old.cash) : initial;
  let units = old ? BigInt(old.units) : 0n;
  let fee = 0n;
  if (old && execute) {
    const value = cash + (units * price) / SCALE;
    const delta = (value * BigInt(old.target) * SCALE) / (100n * price) - units;
    const affordable = (((cash * 10000n) / (10000n + bps)) * SCALE) / price;
    const fill = delta > affordable ? affordable : delta;
    const gross =
      fill > 0n ? (fill * price + SCALE - 1n) / SCALE : (fill * price) / SCALE;
    fee = ((gross < 0n ? -gross : gross) * bps + 9999n) / 10000n;
    cash -= gross + fee;
    units += fill;
  }
  if (cash < 0n || units < 0n) throw new Error('Invalid paper account');
  return {
    cash: String(cash),
    units: String(units),
    fee: String(fee),
    equity: String(cash + (units * price) / SCALE),
  };
}
export function advance(
  old: Frame | undefined,
  bars: { session: number; close: number }[],
  now: number,
): Frame | null {
  const session = latestSession(now);
  if (
    (old && old.session >= session) ||
    session <= Date.parse(season.createdAt)
  )
    return null;
  const closes = new Map(bars.map((b) => [b.session, b.close]));
  const prices: bigint[] = [];
  let day = session;
  for (let i = 0; i <= 60; i++) {
    const close = closes.get(day);
    if (!close || !Number.isFinite(close) || close <= 0) return null;
    const raw = positiveUiNumberToRaw(close, 6);
    if (raw <= 0n) return null;
    prices.push(raw);
    day = previous(day);
  }
  // Require the previous decision before 13 UTC on the fill date. Never catch up missed trades.
  const execute =
    old?.session === previous(session) && old.recorded < session + 13 * 3600000;
  const targets = [
    ...entries.map(({ id, choice }) => ({
      id,
      target: target(choice, prices),
    })),
    { id: 'cash', target: 0 },
    { id: 'hold', target: 100 },
  ];
  const book = (prior: Account[] | undefined, bps: bigint) =>
    targets.map(({ id, target }) => {
      const account = prior?.find((a) => a.id === id);
      if (old && !account) throw new Error('Missing paper account');
      return { id, target, ...settle(account, prices[0], execute, bps) };
    });
  return {
    session,
    recorded: now,
    price: String(prices[0]),
    accounts: book(old?.accounts, 0n),
    withFees: book(old?.withFees, 10n),
  };
}
