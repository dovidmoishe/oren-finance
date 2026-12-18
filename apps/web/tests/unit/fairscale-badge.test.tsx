// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FairScaleBadge } from "@/components/landing/fairscale-badge";
import { fairScaleReviewsUrl, getFairScaleSummary, parseFairScaleSummary } from "@/lib/fairwidget";
import { renderWithProviders } from "./support/render";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FairScale summary", () => {
  it("keeps FairScale's score and rating, and drops a payload that would draw a broken badge", () => {
    expect(parseFairScaleSummary({ slug: "orenfinance", headline: 595, avgRating: 4.4, reviewCount: 5, quotes: [] })).toEqual({ score: 595, rating: 4.4 });
    expect(parseFairScaleSummary({ headline: 595, avgRating: 0, reviewCount: 0 })).toBeUndefined();
    expect(parseFairScaleSummary({ headline: 1_200, avgRating: 4.4, reviewCount: 5 })).toBeUndefined();
    expect(parseFairScaleSummary({ headline: "595", avgRating: 4.4, reviewCount: 5 })).toBeUndefined();
  });

  it("returns nothing instead of failing the page when FairScale errors or times out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 503 })));
    await expect(getFairScaleSummary()).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    await expect(getFairScaleSummary()).resolves.toBeUndefined();
  });
});

describe("FairScaleBadge", () => {
  it("names the score and rating, and opens FairScale to write a review", () => {
    renderWithProviders(<FairScaleBadge summary={{ score: 595, rating: 4.4 }} />);
    expect(screen.getByRole("link", { name: "FairScore 595, rated 4.4 out of 5 on FairScale" })).toHaveAttribute("href", "#fairwidget");
    const write = screen.getByRole("link", { name: "Write a review" });
    expect(write).toHaveAttribute("href", fairScaleReviewsUrl);
    expect(write).toHaveAttribute("target", "_blank");
  });

  it("still leads to the reviews when FairScale sent no numbers", () => {
    renderWithProviders(<FairScaleBadge />);
    expect(screen.getByRole("link", { name: "FairScale reviews" })).toHaveAttribute("href", "#fairwidget");
    expect(screen.queryByText(/out of 5/)).not.toBeInTheDocument();
  });
});
