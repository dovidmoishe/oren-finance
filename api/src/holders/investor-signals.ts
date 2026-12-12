import { parseUiAmount } from '../common/amount';
export interface RankedHolder {
  address: string;
  class: 'unknown' | 'issuer' | 'exchange' | 'pool' | 'investor';
  pct: number;
  amount: string;
}

// Missing ranks and unknown addresses cannot be treated as exits or investors.
export function investorSignals(
  current: RankedHolder[],
  previous: RankedHolder[],
) {
  if (current.length !== 40 || current.some((r) => r.class === 'unknown'))
    return null;
  const investors = current.filter((r) => r.class === 'investor');
  const total = investors.reduce((n, r) => n + r.pct, 0);
  if (investors.length < 10 || total <= 0) return null;
  const concentration = {
    investorTop10Pct: investors.slice(0, 10).reduce((n, r) => n + r.pct, 0),
    investorHhi: investors.reduce((n, r) => n + (r.pct / total) ** 2, 0),
  };
  const prior = new Map(
    previous.filter((r) => r.class === 'investor').map((r) => [r.address, r]),
  );
  const matched = investors.flatMap((r) => {
    const old = prior.get(r.address);
    if (!old) return [];
    const scale = Math.max(
      ...[r.amount, old.amount].map((a) => a.split('.')[1]?.length ?? 0),
    );
    const units = (value: string) => parseUiAmount(value, scale);
    const now = units(r.amount);
    if (now <= 0n) return [];
    const change = now - units(old.amount);
    return [
      {
        flow: (Number((change * 100000000n) / now) / 1e8) * r.pct,
        direction: change > 0n ? 1 : change < 0n ? -1 : 0,
      },
    ];
  });
  const complete =
    previous.length === 40 &&
    !previous.some((r) => r.class === 'unknown') &&
    matched.length >= 10;
  return {
    ...concentration,
    matched: matched.length,
    whaleNetFlowPct: complete ? matched.reduce((n, r) => n + r.flow, 0) : null,
    whaleBreadth: complete
      ? matched.reduce((n, r) => n + r.direction, 0)
      : null,
  };
}
