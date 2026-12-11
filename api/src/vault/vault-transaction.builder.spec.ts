import { decimalToRaw } from './vault-transaction.builder';

describe('vault transaction builder helpers', () => {
  it('converts decimal UI amounts to raw token units', () => {
    expect(decimalToRaw(1.25, 6)).toBe(1_250_000n);
  });
});
