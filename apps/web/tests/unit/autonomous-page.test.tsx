// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { LIMITS, QUESTIONS, autonomousJsonLd } from "@/app/autonomous/autonomous-content";
import { FaqSection, LimitsSection, ResearchSection, WaitlistCtaSection } from "@/app/autonomous/autonomous-sections";

vi.mock("next/image", () => ({ default: () => null }));

it("publishes the same questions it shows, plus the page and its breadcrumbs", () => {
  render(<FaqSection />);
  for (const item of QUESTIONS) {
    expect(screen.getByText(item.question)).toBeInTheDocument();
    expect(screen.getByText(item.answer)).toBeInTheDocument();
  }

  const currentTrading = screen.getByText(/^Yes\. Connect an AI app/);
  expect(currentTrading).toHaveTextContent(/via MCP.*trades you ask for.*rolling out with a waitlist/);

  const { page, breadcrumbs, faq } = autonomousJsonLd();
  expect(page).toMatchObject({ "@type": "WebPage", url: "https://oren.finance/autonomous" });
  expect(breadcrumbs.itemListElement.map((item) => item.item)).toEqual(["https://oren.finance/", "https://oren.finance/autonomous"]);
  expect(faq.mainEntity.map((entity) => [entity.name, entity.acceptedAnswer.text])).toEqual(QUESTIONS.map((item) => [item.question, item.answer]));
});

it("lists each grant limit and links research, agents and guides", () => {
  render(<><LimitsSection /><ResearchSection /></>);
  for (const limit of LIMITS) expect(screen.getByRole("heading", { name: limit.title })).toBeInTheDocument();

  const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(hrefs).toEqual(expect.arrayContaining(["/app/markets", "/app/stocks/nvidia", "/app/stocks/tesla", "/agents", "/blog", "/blog/what-are-tokenized-stocks", "/blog/what-is-an-ai-trading-agent"]));
});

it("sends the waitlist button to the form at the top and keeps a risk note", () => {
  render(<WaitlistCtaSection />);
  const section = screen.getByRole("region", { name: /rolling out/ });
  expect(within(section).getByRole("link", { name: /Join the waitlist/ })).toHaveAttribute("href", "#join");
  expect(section.textContent).toMatch(/you can lose money/);
});

it("page copy avoids em dashes and hype", () => {
  const { container } = render(<><FaqSection /><LimitsSection /><ResearchSection /><WaitlistCtaSection /></>);
  expect(container.textContent).not.toMatch(/—|\blive\b|real-time|no SOL|for free|guarantee|seamless|unlock/i);
});
