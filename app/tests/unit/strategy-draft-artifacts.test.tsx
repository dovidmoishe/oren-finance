import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentArtifacts } from "@/components/agent/agent-artifacts";
import { AgentMessage } from "@/components/agent/agent-conversation";
import { modelLabel, parseDraftView } from "@/lib/strategy-drafts";
import type { StrategyDraftView } from "@/lib/strategy-drafts";
import type { AgentArtifact, AgentDisplayMessage } from "@/types";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({
  auth: { authenticated: true as boolean, userId: "did:privy:user" as string | undefined, getAccessToken: async () => "jwt" },
  sendMessage: vi.fn(),
  getDraft: vi.fn(),
  discardDraft: vi.fn(),
  setRunParams: vi.fn(),
  setRunLimits: vi.fn(),
}));

vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => <a className={className} href={href}>{children}</a>,
}));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => mocks.auth }));
vi.mock("@/components/auth/wallet-context", () => ({ useWallet: () => ({ publicKey: { toBase58: () => "wallet-1" } }) }));
vi.mock("@/store", () => ({
  useAgentStore: (select: (s: { sendMessage: typeof mocks.sendMessage; isSending: boolean }) => unknown) =>
    select({ sendMessage: mocks.sendMessage, isSending: false }),
}));
vi.mock("@/services/strategies-api", () => ({
  getDraft: mocks.getDraft,
  discardDraft: mocks.discardDraft,
  setRunParams: mocks.setRunParams,
  setRunLimits: mocks.setRunLimits,
  runAction: vi.fn(),
}));

const DRAFT_ID = "33333333-3333-4333-8333-333333333333";
const VERSION_ID = "22222222-2222-4222-8222-222222222222";
const handlers = () => ({ onReviewQuote: vi.fn(), onReviewBasket: vi.fn(), onReviewLimitOrder: vi.fn() });
const draftArtifact: AgentArtifact = {
  type: "strategy_draft",
  data: { draftId: DRAFT_ID, status: "drafting", thesis: "Hold QQQ above its 200-day average", assets: ["QQQ"], authorModel: "gpt-5.5", revisesVersionId: null },
};

const view = (over: Partial<StrategyDraftView> = {}): StrategyDraftView => ({
  id: DRAFT_ID,
  status: "drafting",
  thesis: "Hold QQQ above its 200-day average",
  assets: ["QQQ"],
  cadence: "daily",
  revisesVersionId: null,
  reason: null,
  progress: { step: "testing", draft: 2, turn: 3, label: "draft 2 · running the gates", updatedAt: "2026-12-09T00:00:00Z" },
  versionId: null,
  authorModel: "gpt-5.5",
  discarded: false,
  createdAt: "2026-12-09T00:00:00Z",
  updatedAt: "2026-12-09T00:00:00Z",
  result: null,
  ...over,
});

const gated = () =>
  view({
    status: "gated",
    versionId: VERSION_ID,
    progress: null,
    result: {
      card: {
        name: "QQQ 200 Switch",
        summary: "Holds QQQ above its 200-day average, cash otherwise.",
        changesFromThesis: ["You asked to check daily; it checks once a week."],
        assets: ["QQQ"],
        params: [{ name: "days", label: "Average length", value: 200, allowed: "50 to 250" }],
        checks: ["QQQ above its 200-day average"],
        behaviour: { worstDropPct: 30, buyAndHoldWorstDropPct: 80, investedPct: 70, changesPerYear: 4, costPctPerYear: 1 },
        warnings: [],
        gatesPassed: true,
      },
      periods: [
        { label: "2008–2016", from: "2008-01-01", to: "2017-01-01", strategy: { returnPct: 24.7, cagrPct: 2.5, maxDrawdownPct: 30.7, investedPct: 70 }, buyAndHold: { returnPct: 155.8, cagrPct: 11, maxDrawdownPct: 49.4, investedPct: 100 } },
      ],
      stressYears: [],
      defaultLimits: { version: 1, allowedAssets: ["QQQ"], maxPositionPct: 100, maxOrderUsd: 10000, maxDrawdownPct: 25, maxDailyLossPct: null, maxCostPctPerYear: 1, maxRoundTripBps: 100 },
      limitLines: [],
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.authenticated = true;
  mocks.auth.userId = "did:privy:user";
});

describe("strategy draft card", () => {
  it("shows progress while Oren writes the draft", async () => {
    mocks.getDraft.mockResolvedValue(view());
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    expect(await screen.findByText("Draft 2 · backtest, replay and every allowed setting")).toBeInTheDocument();
    const stages = screen.getAllByRole("listitem").filter((item) => /code|prices since 2000|review/.test(item.textContent ?? ""));
    expect(stages.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Write the rules as code.*\(done\)/),
      expect.stringMatching(/Test them on prices since 2000.*\(in progress\)/),
      expect.stringMatching(/Save it for your review.*\(not started\)/),
    ]);
    expect(screen.getByText("Hold QQQ above its 200-day average")).toBeInTheDocument();
    expect(mocks.getDraft).toHaveBeenCalledWith(expect.any(Function), DRAFT_ID, expect.anything());
  });

  it("says when a draft missed a check and is being rewritten", async () => {
    mocks.getDraft.mockResolvedValue({ ...view(), progress: { step: "fixing", draft: 3, turn: 5, label: "", updatedAt: "2026-12-09T00:00:00Z" } });
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    expect(await screen.findByText("Draft 3 missed a check · rewriting it")).toBeInTheDocument();
  });

  it("shows the gated rules with limits first and no headline return", async () => {
    mocks.getDraft.mockResolvedValue(gated());
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    const stop = await screen.findByText("This run stops at 25% down from its peak.");
    const name = screen.getByText("QQQ 200 Switch");
    expect(stop.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("You asked to check daily; it checks once a week.")).toBeInTheDocument();
    expect(screen.getByText(/allowed: 50 to 250/)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /2008–2016/ })).toHaveTextContent(/\+2\.5% a year.*worst drop 30\.7%.*\+11% a year.*worst drop 49\.4%/);
    expect(screen.getByText("Written by GPT-5.5. Passed every gate.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start on paper" })).toHaveAttribute("href", `/app/strategies/${VERSION_ID}`);
  });

  it("asks Oren to change something with the version id", async () => {
    const user = userEvent.setup();
    mocks.getDraft.mockResolvedValue(gated());
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    await user.click(await screen.findByRole("button", { name: "Change something" }));
    expect(mocks.sendMessage).toHaveBeenCalledWith(expect.stringContaining(`version ${VERSION_ID}`), "wallet-1");
  });

  it("discards a finished draft", async () => {
    const user = userEvent.setup();
    mocks.getDraft.mockResolvedValue(gated());
    mocks.discardDraft.mockResolvedValue({ ...gated(), discarded: true });
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    expect(await screen.findByText(/Discarded\./)).toBeInTheDocument();
  });

  it("explains a declined draft and offers another way", async () => {
    const user = userEvent.setup();
    mocks.getDraft.mockResolvedValue(view({ status: "declined", reason: "Earnings dates are not in the data.", progress: null }));
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    expect(await screen.findByText("Oren can't write this one")).toBeInTheDocument();
    expect(screen.getByText("Earnings dates are not in the data.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try another way" }));
    expect(mocks.sendMessage).toHaveBeenCalledWith(expect.stringContaining("Hold QQQ above its 200-day average"), "wallet-1");
  });

  it("asks a signed-out viewer to sign in", () => {
    mocks.auth.authenticated = false;
    mocks.auth.userId = undefined;
    renderWithProviders(<AgentArtifacts artifacts={[draftArtifact]} {...handlers()} />);
    expect(screen.getByText("Sign in to see this strategy draft.")).toBeInTheDocument();
    expect(mocks.getDraft).not.toHaveBeenCalled();
  });
});

describe("run change proposal card", () => {
  it("changes nothing until the user applies it", async () => {
    const user = userEvent.setup();
    mocks.setRunParams.mockResolvedValue({ ok: true });
    const proposal: AgentArtifact = {
      type: "strategy_run_proposal",
      data: {
        runId: "11111111-1111-4111-8111-111111111111",
        name: "QQQ 200 Switch",
        params: [{ name: "days", label: "Average length", from: 200, to: 150 }],
        nextParams: { days: 150 },
        limits: null,
        nextLimits: null,
        reason: "Reacts sooner to a turn.",
      },
    };
    renderWithProviders(<AgentArtifacts artifacts={[proposal]} {...handlers()} />);
    expect(screen.getByText("200 → 150")).toBeInTheDocument();
    expect(mocks.setRunParams).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Apply change" }));
    await waitFor(() => expect(mocks.setRunParams).toHaveBeenCalledWith(expect.any(Function), proposal.data.runId, { days: 150 }));
    expect(await screen.findByText("Applied to the run.")).toBeInTheDocument();
    expect(mocks.setRunLimits).not.toHaveBeenCalled();
  });
});

describe("strategy cards in chat", () => {
  it("render in a finished or reopened message while other cards stay paused", async () => {
    mocks.getDraft.mockResolvedValue(view());
    const analysis = { type: "analysis", data: { ticker: "SPCX" } } as unknown as AgentArtifact;
    const message: AgentDisplayMessage = { id: "a-1", role: "assistant", content: "Drafting it now.", createdAt: "", artifacts: [analysis, draftArtifact] };
    renderWithProviders(<AgentMessage message={message} {...handlers()} />);
    expect(await screen.findByText("Strategy draft · paper")).toBeInTheDocument();
    expect(screen.queryByText("Oren analysis")).not.toBeInTheDocument();
  });

  it("are hidden while the reply is still streaming", () => {
    const message: AgentDisplayMessage = { id: "a-1", role: "assistant", content: "Drafting", createdAt: "", artifacts: [draftArtifact], streaming: true };
    renderWithProviders(<AgentMessage message={message} {...handlers()} />);
    expect(screen.queryByText("Strategy draft · paper")).not.toBeInTheDocument();
  });
});

describe("strategy draft responses", () => {
  it("are checked before the card trusts them", () => {
    expect(parseDraftView(gated()).status).toBe("gated");
    expect(() => parseDraftView({ ...view(), status: "live" })).toThrow();
    expect(() => parseDraftView({ ...view(), result: "x" })).toThrow();
    expect(() => parseDraftView(null)).toThrow();
  });

  it("name the model that wrote the strategy", () => {
    expect(modelLabel("gpt-5.5")).toBe("GPT-5.5");
    expect(modelLabel("cencori/claude-opus-5-5")).toBe("Claude Opus 5.5");
  });
});
