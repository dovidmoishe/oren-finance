// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TradingCard, type TradingCardData } from "@/components/card/trading-card";
import { renderWithProviders } from "./support/render";

const card: TradingCardData = {
  id: "abcdefghijkl",
  number: 7,
  username: "dave",
  name: "Dave",
  label: "Coffee-fuelled builder",
  source: "posts",
  postsRead: 30,
  picks: [
    { assetId: "sbux", ticker: "SBUX", name: "Starbucks", theme: "morning coffee runs", posts: 4 },
    { assetId: "nvda", ticker: "NVDA", name: "NVIDIA", theme: "late-night coding", posts: 6 },
  ],
};

describe("the card face", () => {
  it("keeps the face short: the handle, the label as its biggest line, then the stocks", () => {
    renderWithProviders(<TradingCard card={card} />);
    expect(screen.getByText("Coffee-fuelled builder")).toHaveClass("text-[26px]", "line-clamp-2");
    expect(screen.getByText("@dave")).toBeInTheDocument();
    // The name and a stat line would only repeat the handle and the first stock's row.
    expect(screen.queryByText("Dave")).not.toBeInTheDocument();
    expect(screen.queryByText(/Most posted about/)).not.toBeInTheDocument();
  });

  it("fits a 40-character label and a 15-character handle", () => {
    const label = "Relentlessly caffeinated weekend builder";
    expect(label).toHaveLength(40);
    renderWithProviders(<TradingCard card={{ ...card, label, username: "abcdefghijklmno" }} />);
    // A smaller step, clamped to two lines; the handle truncates in place.
    expect(screen.getByText(label)).toHaveClass("text-[19px]", "line-clamp-2", "break-words");
    expect(screen.getByText("@abcdefghijklmno")).toHaveClass("truncate");
  });

  it("falls back to the name as the hero on cards made before labels", () => {
    renderWithProviders(<TradingCard card={{ ...card, label: undefined }} />);
    expect(screen.getByText("Dave")).toHaveClass("text-[26px]");
  });
});
