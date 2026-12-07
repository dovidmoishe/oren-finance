import { describe, expect, it } from "vitest";
import { applyMixRequest, equalMix, initialMix, mixAmounts, setMixWeight, toggleMixStock, type MixHolding, type MixSymbol } from "@/components/landing/stock-mix-model";

function expectValid(holdings: MixHolding[]) {
  expect(holdings.length).toBeGreaterThanOrEqual(1);
  expect(holdings.length).toBeLessThanOrEqual(4);
  expect(new Set(holdings.map((holding) => holding.symbol)).size).toBe(holdings.length);
  expect(holdings.reduce((total, holding) => total + holding.weight, 0)).toBe(100);
  for (const { weight } of holdings) {
    expect(Number.isInteger(weight) && weight >= 0 && weight <= 100).toBe(true);
  }
}

describe("landing stock mix", () => {
  it("keeps the chosen slider percentage and redistributes the rest exactly", () => {
    for (let percent = 0; percent <= 100; percent++) {
      const mix = setMixWeight(initialMix, "NVDA", percent);
      expectValid(mix);
      expect(mix.find((holding) => holding.symbol === "NVDA")?.weight).toBe(percent);
    }
    const restored = setMixWeight(setMixWeight(initialMix, "NVDA", 100), "NVDA", 40);
    expectValid(restored);
    expect(restored[1].weight).toBe(30);
    expect(restored[2].weight).toBe(30);
  });

  it("keeps a nonempty mix at 100 percent through adds, removes and equalizing", () => {
    let mix = initialMix;
    const symbols: MixSymbol[] = ["NVDA", "AAPL", "MSFT", "TSLA"];
    for (let index = 0; index < 100; index++) {
      mix = toggleMixStock(mix, symbols[index % 4]);
      expectValid(mix);
      mix = setMixWeight(mix, mix[0].symbol, (index * 17) % 101);
      expectValid(mix);
      expectValid(equalMix(mix));
    }
    const only: MixHolding[] = [{ symbol: "AAPL", weight: 100 }];
    expect(toggleMixStock(only, "AAPL")).toBe(only);
    expect(setMixWeight(only, "AAPL", 30)[0].weight).toBe(100);
    expect(initialMix[0].weight).toBe(40);
  });

  it("splits the budget into amounts that add up in whole cents", () => {
    for (const budget of [100, 500, 1000, 100.01]) {
      const amounts = mixAmounts(equalMix(initialMix), budget);
      expect(amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0)).toBe(Math.round(budget * 100));
    }
  });

  it("handles demo requests locally, within bounds, keeping the mix valid", () => {
    const added = applyMixRequest(initialMix, 1000, "Add Tesla");
    expectValid(added.holdings);
    expect(added.holdings).toHaveLength(4);
    expect(applyMixRequest(added.holdings, 1000, "Add Tesla").holdings).toHaveLength(4);
    const equal = applyMixRequest(added.holdings, 1000, "Make it equal and use $500");
    expect(equal.budget).toBe(500);
    expect(equal.holdings.every((holding) => holding.weight === 25)).toBe(true);
    expect(applyMixRequest(initialMix, 1000, "Use $999999").budget).toBe(1000);
    expect(applyMixRequest(initialMix, 1000, "Buy everything").recognized).toBe(false);
    const reduced = applyMixRequest(initialMix, 1000, "Less NVIDIA");
    expect(reduced.holdings[0].weight).toBe(30);
    expectValid(reduced.holdings);
  });
});
