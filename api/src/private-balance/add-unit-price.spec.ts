jest.mock('@solana/web3.js', () => ({ VersionedTransaction: jest.fn() }));
import { addUnitPrice } from './rings-deposit.builder';

describe('addUnitPrice', () => {
  it('adds 20% to the live estimate', () => {
    expect(addUnitPrice(50_000)).toBe(60_000n);
    expect(addUnitPrice(33_333.2)).toBe(40_000n);
  });

  it('keeps between the floor and the cap', () => {
    expect(addUnitPrice(1_000)).toBe(20_000n);
    expect(addUnitPrice(5_000_000)).toBe(1_000_000n);
  });

  it('uses the floor when there is no usable estimate', () => {
    for (const estimate of [undefined, null, 0, -5, Number.NaN, '50000'])
      expect(addUnitPrice(estimate)).toBe(20_000n);
  });
});
