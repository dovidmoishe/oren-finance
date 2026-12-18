// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteResponse, StockDetail, TradeIntent } from "@/types";
import { renderWithProviders } from "./support/render";

const WALLET = "11111111111111111111111111111111";

const mocks = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  wallet: {} as { connected: boolean; publicKey?: { toBase58: () => string } },
  portfolio: undefined as unknown,
  getExecutionQuote: vi.fn(),
  proposeLimitOrder: vi.fn(),
}));

vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => mocks.auth }));
vi.mock("@/components/auth/wallet-context", () => ({ useWallet: () => mocks.wallet }));
vi.mock("@/hooks/queries/portfolio", () => ({ usePortfolioQuery: () => ({ data: mocks.portfolio }) }));
vi.mock("@/hooks/queries/limit-orders", () => ({ useOpenLimitOrdersQuery: () => ({ data: [] }) }));
vi.mock("@/hooks/use-portfolio-refresh", () => ({ usePortfolioRefresh: () => async () => {} }));
vi.mock("@/services", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services")>()),
  getExecutionQuote: mocks.getExecutionQuote,
  proposeLimitOrder: mocks.proposeLimitOrder,
}));
vi.mock("@/components/trading/quote-review-modal", () => ({
  QuoteReviewModal: ({ open, quote }: { open: boolean; quote?: QuoteResponse }) => open ? <div role="dialog">{`Reviewing ${quote?.outputAmount}`}</div> : null,
}));
vi.mock("@/components/trading/limit-order-review-modal", () => ({
  LimitOrderReviewModal: ({ open }: { open: boolean }) => open ? <div role="dialog">Reviewing limit</div> : null,
}));

const { StockTradeTicket } = await import("@/components/trading/stock-trade-ticket");
const { useExecutionStore } = await import("@/store");

const stock = {
  assetId: "nvda",
  ticker: "NVDA",
  name: "NVIDIA",
  priceUsd: 50,
  variants: [{ tradable: true }],
} as unknown as StockDetail;

function quoteFor(intent: TradeIntent, outputAmount = 1.95): QuoteResponse {
  return {
    id: "q1", assetId: intent.assetId, ticker: intent.ticker, side: intent.side,
    variant: { symbol: "NVDAx", decimals: 8 }, inputMint: "usdc", outputMint: "nvdax",
    inputSymbol: "USDC", outputSymbol: "NVDAx", inputAmount: intent.amountUsd ?? 0, outputAmount,
    estimatedPriceUsd: 51, amountUsd: intent.amountUsd ?? 0, priceImpactPercent: 0.1, minimumOutputAmount: 1.9,
    slippageBps: 50, provider: "jupiter", expiresAt: new Date(Date.now() + 30_000).toISOString(), quotedAt: new Date().toISOString(),
  } as unknown as QuoteResponse;
}

beforeEach(() => {
  useExecutionStore.getState().resetTrade();
  mocks.getExecutionQuote.mockReset();
  mocks.proposeLimitOrder.mockReset();
  mocks.portfolio = { cashValueUsd: 500, positions: [{ assetId: "nvda", ticker: "NVDA", availableQuantity: 3 }] };
  mocks.wallet = { connected: true, publicKey: { toBase58: () => WALLET } };
  mocks.auth = { ready: true, configured: true, authenticated: true, open: vi.fn(), createWallet: vi.fn(async () => {}), getAccessToken: async () => "token" };
});

describe("StockTradeTicket", () => {
  it("auto-quotes the default buy and opens the review", async () => {
    mocks.getExecutionQuote.mockImplementation(async (intent: TradeIntent) => quoteFor(intent));
    renderWithProviders(<StockTradeTicket stock={stock} />);

    await waitFor(() => expect(screen.getByText("Minimum received").nextSibling).toHaveTextContent("1.9 NVDAx"), { timeout: 2000 });
    expect(mocks.getExecutionQuote).toHaveBeenCalledTimes(1);
    expect(mocks.getExecutionQuote.mock.calls[0][0]).toMatchObject({ wallet: WALLET, assetId: "nvda", side: "buy", amountUsd: 100, slippageBps: 50 });

    await userEvent.click(screen.getByRole("button", { name: "Buy NVDA" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Reviewing 1.95");
  });

  it("blocks a buy above the cash balance", async () => {
    renderWithProviders(<StockTradeTicket stock={stock} />);
    const input = screen.getByRole("textbox", { name: "USDC amount" });
    await userEvent.clear(input);
    await userEvent.type(input, "900");
    expect(screen.getByText("Insufficient USDC cash balance.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buy NVDA" })).toBeDisabled();
  });

  // Catches a details row that shows a stand-in before the server quotes: the stock
  // price as the rate, a catalog route count, or a guessed fee.
  it("shows — for every detail until the server quotes", async () => {
    mocks.getExecutionQuote.mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<StockTradeTicket stock={stock} />);
    await userEvent.click(screen.getByText("Details"));
    for (const label of ["Route", "Minimum received", "Rate", "Network fee"]) {
      expect(screen.getByText(label).nextSibling).toHaveTextContent(/^—$/);
    }
  });

  // Catches a preset that only highlights, or that sets something other than the pay amount.
  it("fills the buy amount from a preset and quotes that amount", async () => {
    mocks.getExecutionQuote.mockImplementation(async (intent: TradeIntent) => quoteFor(intent));
    renderWithProviders(<StockTradeTicket stock={stock} />);
    await userEvent.click(screen.getByRole("button", { name: "$25" }));
    expect(screen.getByRole("textbox", { name: "USDC amount" })).toHaveValue("25");
    expect(screen.getByRole("button", { name: "$25" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(mocks.getExecutionQuote).toHaveBeenLastCalledWith(expect.objectContaining({ side: "buy", amountUsd: 25 })), { timeout: 2000 });
  });

  // The default $100 buy at $50 a share becomes 2 NVDA, not 100 NVDA.
  it("switches to selling the shares the typed dollars buy, then fills the stock balance with Max", async () => {
    mocks.getExecutionQuote.mockImplementation(async (intent: TradeIntent) => quoteFor(intent));
    renderWithProviders(<StockTradeTicket stock={stock} />);
    await userEvent.click(screen.getByRole("button", { name: "Sell" }));
    expect(screen.queryByRole("button", { name: "$25" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "NVDA amount" })).toHaveValue("2");
    await waitFor(() => expect(mocks.getExecutionQuote).toHaveBeenLastCalledWith(expect.objectContaining({ side: "sell", amount: 2 })), { timeout: 2000 });
    await userEvent.click(screen.getByRole("button", { name: "Buy" }));
    expect(screen.getByRole("textbox", { name: "USDC amount" })).toHaveValue("100");
    await userEvent.click(screen.getByRole("button", { name: "Sell" }));
    await userEvent.click(screen.getByRole("button", { name: "Max" }));
    expect(screen.getByRole("textbox", { name: "NVDA amount" })).toHaveValue("3");
    await waitFor(() => expect(mocks.getExecutionQuote).toHaveBeenLastCalledWith(expect.objectContaining({ side: "sell", amount: 3 })), { timeout: 2000 });
  });

  it("shows the no-route detail when the API finds no live route", async () => {
    mocks.getExecutionQuote.mockRejectedValue(new Error("No swap routes found"));
    renderWithProviders(<StockTradeTicket stock={stock} />);
    expect(await screen.findByText(/No live route is available for NVDA at this amount/, undefined, { timeout: 2000 })).toBeInTheDocument();
  });

  it("proposes a limit order at the typed price", async () => {
    mocks.getExecutionQuote.mockImplementation(async (intent: TradeIntent) => quoteFor(intent));
    mocks.proposeLimitOrder.mockResolvedValue({ id: "proposal" });
    renderWithProviders(<StockTradeTicket stock={stock} />);
    await userEvent.click(screen.getByRole("switch"));
    await userEvent.type(screen.getByRole("textbox", { name: "Limit price in USD" }), "40");
    expect(screen.getByText("If filled").nextSibling).toHaveTextContent("2.5 NVDA");
    await userEvent.click(screen.getByRole("button", { name: "Review limit order" }));
    expect(mocks.proposeLimitOrder).toHaveBeenCalledWith(expect.objectContaining({ wallet: WALLET, side: "buy", amountUsd: 100, limitPriceUsd: 40, slippageBps: 0 }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Reviewing limit");
  });

  it("asks a signed-out visitor to sign in without quoting", async () => {
    mocks.wallet = { connected: false };
    mocks.auth = { ...mocks.auth, authenticated: false };
    mocks.portfolio = undefined;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<StockTradeTicket stock={stock} />);
    // Unknown cash is not shown as a zero balance.
    expect(screen.queryByText(/available/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in to buy" }));
    expect(mocks.auth.open).toHaveBeenCalled();
    // Holdings are unknown, not zero, so selling is not called insufficient.
    await user.click(screen.getByRole("button", { name: "Sell" }));
    expect(screen.getByRole("button", { name: "Sign in to sell" })).toBeEnabled();
    expect(screen.queryByText(/insufficient/i)).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(mocks.getExecutionQuote).not.toHaveBeenCalled();
  });
});
