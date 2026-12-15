import { canonicalJson, sha256 } from '../bench/portfolios/dataset';
import { PROTOCOL } from '../bench/portfolios/protocol';
import { BENCH_FEES } from '../historical/portfolio';

const costs = BENCH_FEES.map((feeBps) => ({
  id: feeBps === 0 ? 'no_fees' : 'ten_bps',
  multiplier: 1,
  feeBps,
  feeOnly: true,
  fixedFeeUsdcRaw: '0',
}));
export const PUBLIC_SIMULATOR = sha256(canonicalJson({ ...PROTOCOL, costs }));
export const PUBLIC_COSTS = costs.map((cost) => ({
  ...cost,
  fixedFeeUsdcRaw: BigInt(cost.fixedFeeUsdcRaw),
}));
