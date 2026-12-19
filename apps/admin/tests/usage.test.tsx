import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  formatCost,
  parseUsageReport,
  UsageReportShapeError,
} from "../src/usage-model";
import { AccountTable, ModelTable, UsageMetrics } from "../src/usage";

const sums = {
  runs: 3,
  inputTokens: 6300,
  outputTokens: 1050,
  cachedInputTokens: 30,
  reasoningTokens: 15,
};
const wire = {
  totals: { ...sums, costUsd: null, accounts: 2, unattributedRuns: 1 },
  models: [{ model: "cencori/gpt-5.5", ...sums, costUsd: 0.004 }],
  rows: [
    {
      userId: "did:privy:abc",
      wallet: "WalletSignedIn111",
      chatRuns: 1,
      lastRunAt: "2026-12-18T10:00:00.000Z",
      ...sums,
      costUsd: 1.25,
    },
    {
      userId: null,
      wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      chatRuns: 1,
      lastRunAt: "2026-12-18T09:00:00.000Z",
      ...sums,
      costUsd: null,
    },
  ],
  page: 1,
  hasNext: false,
  note: "Tokens recorded by Oren.",
};

describe("token usage report", () => {
  it("parses the report and refuses a malformed one", () => {
    const report = parseUsageReport(wire);
    expect(report.totals.costUsd).toBeNull();
    expect(report.rows[1]).toMatchObject({ userId: null, costUsd: null });
    expect(() =>
      parseUsageReport({ ...wire, totals: { ...wire.totals, runs: "3" } }),
    ).toThrow(UsageReportShapeError);
    // A row must name someone: a user, a wallet or both.
    expect(() =>
      parseUsageReport({
        ...wire,
        rows: [{ ...wire.rows[0], userId: null, wallet: null }],
      }),
    ).toThrow(UsageReportShapeError);
    expect(() => parseUsageReport(null)).toThrow(UsageReportShapeError);
  });

  it("shows unknown cost as a dash and never rounds a real cost down to $0.00", () => {
    expect(formatCost(null)).toBe("—");
    expect(formatCost(0.004)).toBe("< $0.01");
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost(1.25)).toBe("$1.25");
  });

  it("names each account and gateway, with unknown cost left blank", () => {
    const report = parseUsageReport(wire);
    const accounts = renderToStaticMarkup(<AccountTable rows={report.rows} />);
    expect(accounts).toContain("did:privy:abc");
    expect(accounts).toContain("Wallet WalletSignedIn111");
    // The wallet-only account is labelled by its wallet, not left empty.
    expect(accounts).toContain("Wallet 7xKXtg2C…osgAsU");
    expect(accounts).toContain("$1.25");
    expect(accounts).toContain("—");
    const models = renderToStaticMarkup(<ModelTable rows={report.models} />);
    expect(models).toContain(">gpt-5.5<");
    expect(models).toContain(">cencori<");
    const metrics = renderToStaticMarkup(
      <UsageMetrics report={report} loading={false} dimmed={false} />,
    );
    expect(metrics).toContain("7,350");
    expect(metrics).toContain("Some runs had no price");
    expect(metrics).toContain("1 not tied to an account");
  });
});
