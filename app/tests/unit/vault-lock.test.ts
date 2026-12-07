import { describe, expect, it } from "vitest";
import { maximumUnlockDate, minimumUnlockDate, unlockDateProblem } from "@/lib/vault-lock";

const now = Date.parse("2026-12-07T15:00:00.000Z");

describe("vault unlock date", () => {
  it("offers tomorrow through ten years out", () => {
    expect(minimumUnlockDate(now)).toBe("2026-12-08");
    expect(maximumUnlockDate(now)).toBe("2036-12-07");
  });

  it("accepts a date inside the window", () => {
    expect(unlockDateProblem("2027-03-07", now)).toBeUndefined();
    expect(unlockDateProblem("2036-12-07", now)).toBeUndefined();
  });

  it("rejects a missing, past or too distant date", () => {
    expect(unlockDateProblem("", now)).toBe("missing");
    expect(unlockDateProblem("2026-12-07", now)).toBe("notFuture");
    expect(unlockDateProblem("not-a-date", now)).toBe("notFuture");
    expect(unlockDateProblem("2036-12-08", now)).toBe("tooFar");
  });

  it("stays inside the program's 10 × 366-day bound", () => {
    const programMaxMs = 10 * 366 * 86_400_000;
    expect(Date.parse(`${maximumUnlockDate(now)}T00:00:00.000Z`) - now).toBeLessThan(programMaxMs);
  });
});
