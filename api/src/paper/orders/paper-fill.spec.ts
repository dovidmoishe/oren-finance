import { PAPER_MODEL } from '../../../types/paper';
import { sellFill, sellQuantity } from './paper-fill';
import { PaperOrderTooSmallError } from './paper-order.errors';

const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);
const sub = (output: bigint) => ({
  input: '1000',
  // Gross enough that the 1 bp allowance leaves `output` net.
  quotedOutput: ((output * 10000n + 9998n) / 9999n).toString(),
});

describe('paper fills', () => {
  it('refuses a percent that rounds to no tokens before anything is quoted', () => {
    expect(() => sellQuantity(50n, 1)).toThrow(PaperOrderTooSmallError);
    expect(sellQuantity(50n, 100)).toBe(50n);
  });

  it('refuses a partial sell under the fee but closes out a whole holding with the fee capped', () => {
    expect(() => sellFill(sub(FEE / 2n))).toThrow(PaperOrderTooSmallError);
    const fill = sellFill(sub(FEE / 2n), true);
    expect(fill.feeUsdcRaw).toBe(fill.outputRaw);
    expect(fill.cashDeltaRaw).toBe(0n);
  });
});
