// @vitest-environment jsdom
import { it, expect } from "vitest";
import { screen, fireEvent, within } from "@testing-library/react";
import { outcomes } from "@/app/bench/outcomes";
import { FeeProvider } from "@/app/bench/fees";
import { Replay } from "@/app/bench/replay";
import { Bench } from "@/app/bench/results";
import { stats, suites, names } from "@/app/bench/study";
import { classifyAttempt, fmtSigned, rankLabel, rankRows } from "@/app/bench/blind-model";
import { renderWithProviders } from "./support/render";

import { evidence } from "@/app/bench/evidence";

const { study, blind, history, year, season } = evidence;

it("publishes complete matched attempts without answers, model prompts or customer fields", () => {
  for (const m of study.models) {
    const r = stats(study, m.gatewayModel);
    expect(r.groups.map((g) => g.rows.map((a) => a.attempt))).toEqual(
      suites.map(() => [1, 2, 3, 4, 5]),
    );
    expect(r.passed).toBe(
      study.trials.filter((t) => t.requested === m.gatewayModel && t.pass)
        .length,
    );
  }
  expect(JSON.stringify(study)).not.toMatch(
    /"(answer|prompt|reference|ownerId|apiKey|messages|source|toolCalls|requestId)":/,
  );
});

it("ranks blind multi-attempt strategies across dimensions and opens the public code inspector", () => {
  renderWithProviders(<Bench data={evidence} />);
  expect(screen.getByText("Multi-strategy blind evaluation")).toBeInTheDocument();
  expect(screen.getByText(/ignores slippage/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "No fees" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const firstModel = blind.rows[0];
  const modelScore = () => screen.getByRole("button", { name: new RegExp(names[firstModel.id]) });
  expect(modelScore()).toHaveTextContent(fmtSigned(firstModel.byCost[0].score, ""));
  expect(firstModel.score).toEqual(firstModel.byCost[0].score);
  // Cash scores 0 and sits beside equal weight, so a board of negative scores is not read as a win.
  expect(screen.getAllByText("(No-AI baseline)")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "0.10% fee" }));
  expect(screen.getByRole("button", { name: "0.10% fee" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(modelScore()).toHaveTextContent(fmtSigned(firstModel.byCost[1].score, ""));
  fireEvent.click(screen.getByRole("button", { name: "Live Arena" }));
  expect(screen.getByRole("button", { name: "0.10% fee" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "No fees" }));
  fireEvent.click(screen.getByRole("button", { name: "Blind Eval" }));
  expect(screen.getByText("Performance by market regime")).toBeInTheDocument();

  for (const dim of ["Profitability", "Risk Control", "Consistency", "Reliability"]) {
    const btn = screen.getByRole("button", { name: dim });
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
  }

  fireEvent.click(modelScore());

  const inspectButtons = screen.getAllByRole("button", {
    name: "Code & replay",
  });
  expect(inspectButtons.length).toBeGreaterThan(0);
  inspectButtons[0].focus();
  fireEvent.click(inspectButtons[0]);

  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText("Sandbox JavaScript")).toBeInTheDocument();
  expect(
    within(dialog).getByText("Strategy equity across all 4 hidden regimes"),
  ).toBeInTheDocument();
  const close = within(dialog).getByRole("button", { name: "Close" });
  expect(close).toHaveFocus();
  expect(inspectButtons[0].closest("[inert]")).not.toBeNull();
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(inspectButtons[0]).toHaveFocus();
  expect(inspectButtons[0].closest("[inert]")).toBeNull();
});

it("filters fixed tasks and compares two models inside the Fixed Tasks tab", () => {
  renderWithProviders(<Bench data={evidence} />);
  fireEvent.click(screen.getByRole("button", { name: "Fixed Tasks" }));
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "RiskBench" },
  });
  const id = study.models[0].gatewayModel;
  const button = screen.getByRole("button", { name: new RegExp(names[id]) });
  expect(
    within(button).getByText(stats(study, id, "RiskBench").passed + "/5"),
  ).toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.getByText("Cost per pass")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Compare two" }));
  const [a, b] = screen.getAllByRole("combobox");
  expect(a).toHaveValue("gemini-4-neon");
  expect(b).toHaveValue("gemini-4-hydrogen");
  expect(within(b).getByText(names["gemini-4-neon"])).toBeDisabled();
});

it("scrubs the shared ledger and switches cost assumptions for the same session", () => {
  renderWithProviders(<Bench data={evidence} />);
  fireEvent.click(screen.getByRole("button", { name: "Method" }));
  fireEvent.click(screen.getByText(/Inspect the synthetic/));
  const range = screen.getByRole("slider");
  fireEvent.change(range, { target: { value: "150" } });
  expect(screen.getByText(new RegExp(study.dates[150]))).toBeInTheDocument();
  expect(study.curves.every((curve) => curve.runs[0].summary.costUsd === 0)).toBe(true);
  const before = screen.getByRole("button", {
    name: /Model momentum/,
  }).textContent;
  fireEvent.click(screen.getByRole("button", { name: "0.10% fee" }));
  expect(
    screen.getByRole("button", { name: /Model momentum/ }).textContent,
  ).not.toBe(before);
  expect(range).toHaveValue("150");
});

it("keeps the short-test pass visible when the long replay diverges", () => {
  const failed = study.excluded[0];
  const [id, round] = failed.id.split("/");
  expect(
    study.trials.find(
      (r) =>
        r.requested === id &&
        r.suite === "StrategyBench" &&
        r.attempt === Number(round),
    )?.pass,
  ).toBe(true);
  expect(study.implementations).not.toContain(failed.id);
  renderWithProviders(<Bench data={evidence} />);
  fireEvent.click(screen.getByRole("button", { name: "Method" }));
  fireEvent.click(screen.getByText(/Inspect the synthetic/));
  expect(screen.getByText(/Excluded from replay/)).toHaveTextContent(names[id]);
});

it("shows the frozen choices before any live paper results exist", () => {
  renderWithProviders(<Bench data={evidence} />);
  fireEvent.click(screen.getByRole("button", { name: "Live Arena" }));
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(
    season.entries.length + 3,
  );
  expect(screen.getByText(/20-session average/)).toBeInTheDocument();
  expect(screen.queryByText(/\$0\.00/)).toBeNull();
});

it("replays the full no-cost year, inspects code, and compares two designs without changing the session", () => {
  renderWithProviders(<Bench data={evidence} />);
  fireEvent.click(screen.getByRole("button", { name: "1Y Replay" }));
  const button = (name: string) => screen.getByRole("button", { name });
  const slider = screen.getByRole("slider");
  expect(slider).toHaveValue(String(year.dates.length - 1));
  expect(screen.queryByText(/0\.20%/)).toBeNull();
  expect(button("No fees")).toHaveAttribute("aria-pressed", "true");
  for (const entry of year.entries) {
    const key = screen.getByRole("button", {
      name: new RegExp(names[entry.id]),
    });
    expect(key).toHaveTextContent(
      ((entry.runs[0][year.dates.length - 1][0] / 10000 - 1) * 100).toFixed(2) +
        "%",
    );
  }
  fireEvent.click(screen.getAllByRole("button", { name: "Inspect code" })[0]);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  fireEvent.click(button("Compare two"));
  const left = screen.getByRole("combobox", { name: "First model" });
  const right = screen.getByRole("combobox", { name: "Second model" });
  expect(left).toHaveValue("gemini-4-neon");
  expect(within(right).getByText(names["gemini-4-neon"])).toBeDisabled();
  fireEvent.change(slider, { target: { value: "120" } });
  const amounts = screen.getAllByText(/fills ·/).map((p) => p.textContent);
  fireEvent.click(button("0.10% fee"));
  expect(screen.getAllByText(/fills ·/).map((p) => p.textContent)).not.toEqual(
    amounts,
  );
  expect(slider).toHaveValue("120");
  fireEvent.change(screen.getByRole("combobox", { name: "Replay period" }), {
    target: { value: "original" },
  });
  expect(screen.getByRole("slider")).toHaveValue(
    String(history.dates.length - 1),
  );
  expect(
    screen.getByRole("button", { name: /Gemini 4 Neon/ }),
  ).toBeInTheDocument();
});

it("retains the same model designs and charges zero for every no-cost fill", () => {
  for (const entry of year.entries) {
    expect(history.entries.find((r) => r.id === entry.id)?.hash).toBe(
      entry.hash,
    );
    expect(entry.code).toContain("function evaluate");
    expect(entry.runs[0].every((row) => row[1] === 0)).toBe(true);
    expect(entry.runs[1].some((row) => row[1] > 0)).toBe(true);
  }
});

it("measures performance against the same session and cost, excluding future losses", () => {
  const dates = [
    "2026-01-02",
    "2026-01-30",
    "2026-02-02",
    "2026-02-03",
    "2026-03-02",
  ];
  const make = (id: string, values: number[]) => ({
    id,
    runs: [
      [],
      values.map((v, i) => [v, 2 * i, i, v < 100 ? (100 - v) * 100 : 0]),
    ],
  });
  const model = make("one", [100, 110, 105, 115, 60]);
  const ref = make("equal", [100, 105, 106, 112, 90]);
  const mid = outcomes(model, ref, dates, 1, 2);
  expect(mid).toMatchObject({
    profit: 5,
    relative: -1,
    drawdown: -0,
    beaten: 1,
    profitable: 1,
    fills: 2,
  });
  expect(mid.months[1].gain).toBeCloseTo(105 / 110 - 1);
  expect(outcomes(model, ref, dates, 1, 4).drawdown).toBe(-0.4);
});

// Catches a ranking sign error (largest drawdown first) or a missing metric outranking a real one.
it("ranks blind rows by the chosen dimension with missing metrics last", () => {
  const metrics = (score: number | null, medianDrawdown: number | null) => ({
    score,
    medianDrawdown,
    medianNet: null,
    beatScoreRate: null,
    reliabilityPct: 100,
  });
  const rows = [
    { id: "deep", byCost: [metrics(5, 9)] },
    { id: "unknown", byCost: [metrics(null, null)] },
    { id: "shallow", byCost: [metrics(1, 2)] },
  ];
  expect(rankRows(rows, 0, "overall").map((r) => r.id)).toEqual(["deep", "shallow", "unknown"]);
  expect(rankRows(rows, 0, "risk").map((r) => r.id)).toEqual(["shallow", "deep", "unknown"]);
  expect(rows.map((r) => r.id)).toEqual(["deep", "unknown", "shallow"]);
});

// Catches an attempt that was generated but never scored being shown as valid (and crashing on byCost).
it("shows every unscored blind attempt as failed with its recorded reason", () => {
  for (const row of blind.rows) {
    for (const attempt of row.attempts) {
      const view = classifyAttempt(attempt);
      expect(view.kind).toBe("byCost" in attempt ? "valid" : "failed");
      if (view.kind === "failed") expect(view.attempt.failure).toBe("failure" in attempt ? attempt.failure : "—");
    }
  }
});

// Catches the overall board showing a firm place ("1") for models whose score ranges overlap.
it("shows the overall rank as the range the score intervals allow", () => {
  expect(rankLabel([1, 7], "overall", 1)).toBe("1–7");
  expect(rankLabel([3, 3], "overall", 3)).toBe("3");
  expect(rankLabel(null, "overall", 4)).toBe("—");
  expect(rankLabel([1, 7], "risk", 2)).toBe("2");
});

it("keeps baseline replay controls usable when every submission was excluded", () => {
  const panel = {
    ...study,
    implementations: [],
    curves: study.curves.filter((curve) => curve.id !== "momentum"),
  };
  renderWithProviders(<FeeProvider><Replay panel={panel} /></FeeProvider>);
  expect(screen.queryByRole("button", { name: /Model momentum/ })).toBeNull();
  const cash = screen.getByRole("button", { name: /Cash/ });
  fireEvent.click(cash);
  expect(cash).toHaveAttribute("aria-pressed", "false");
});
