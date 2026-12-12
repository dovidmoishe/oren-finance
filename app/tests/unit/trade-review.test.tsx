// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserTradeReview } from "@/app/app/trades/review/[id]/trade-review";
import { USDC_MINT } from "@/lib/constants";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({ quote: vi.fn() }));

vi.mock("@/services/mcp-api-origin", () => ({ mcpApiOrigin: () => "https://api.example.com" }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ authenticated: true, address: "wallet", getAccessToken: async () => "token", open: vi.fn() }),
}));
vi.mock("@/hooks/use-quote-execution", () => ({
  useQuoteExecution: () => ({ flowStatus: "idle", resetFeedback: vi.fn(), executeQuote: vi.fn() }),
}));
vi.mock("@/components/trading/quote-review-modal", () => ({
  QuoteReviewModal: ({ open }: { open: boolean }) => (open ? <div role="dialog">Quote ready</div> : null),
}));
vi.mock("@/services/execution-service", () => ({ getExecutionQuote: mocks.quote }));

const STOCK = "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu";
const future = new Date(Date.now() + 10 * 60_000).toISOString();

function intent(overrides: Record<string, unknown> = {}) {
  return { id: "intent-1", assetId: "aapl", ticker: "AAPL", side: "buy", stockMint: STOCK, amountUsd: 100, slippageBps: 50, wallet: "wallet", expiresAt: future, ...overrides };
}

function serve(body: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })));
}

function quote(overrides: Record<string, unknown> = {}) {
  return {
    id: "q", assetId: "aapl", ticker: "AAPL", side: "buy", variant: { mint: STOCK, symbol: "AAPLx", name: "Apple", decimals: 8, tradable: true },
    inputMint: USDC_MINT, outputMint: STOCK, inputSymbol: "USDC", outputSymbol: "AAPLx", inputAmount: 100, outputAmount: 0.5,
    estimatedPriceUsd: 200, amountUsd: 100, priceImpactPercent: 0, slippageBps: 50, provider: "jupiter", expiresAt: future, quotedAt: future,
    ...overrides,
  };
}

beforeEach(() => mocks.quote.mockReset());

describe("BrowserTradeReview", () => {
  it("shows the agent's request in the reader's format", async () => {
    serve(intent());
    renderWithProviders(<BrowserTradeReview intentId="intent-1" />);
    expect(await screen.findByText("Spend: $100.00 USDC")).toBeInTheDocument();
    expect(screen.getByText("Maximum slippage: 0.5%")).toBeInTheDocument();
    expect(screen.getByRole("heading")).toHaveTextContent("Review agent buy request");
  });

  it("shows an unknown spend as unknown, not $undefined", async () => {
    serve(intent({ amountUsd: undefined }));
    renderWithProviders(<BrowserTradeReview intentId="intent-1" />);
    expect(await screen.findByText("Spend: — USDC")).toBeInTheDocument();
  });

  it("refuses a request for another wallet", async () => {
    serve(intent({ wallet: "someone-else" }));
    renderWithProviders(<BrowserTradeReview intentId="intent-1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This request expired or is unavailable.");
  });

  it("opens review only for a quote that matches the request exactly", async () => {
    serve(intent());
    mocks.quote.mockResolvedValueOnce(quote({ amountUsd: 100.01 })).mockResolvedValueOnce(quote());
    renderWithProviders(<BrowserTradeReview intentId="intent-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Get quote to review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The quote does not match this request.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Get quote to review" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Quote ready");
  });
});
