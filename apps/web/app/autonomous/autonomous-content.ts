import { AUTONOMOUS_DESCRIPTION, AUTONOMOUS_TITLE, SITE_NAME, SITE_URL, absoluteUrl, breadcrumbJsonLd, faqJsonLd } from "@/lib/seo";

export const AUTONOMOUS_PATH = "/autonomous";

/** The limits a trading grant enforces in apps/api/src/mcp-auth/trade-budget.ts and api-trade-request.ts. Add one here only when the API checks it. */
export const LIMITS = [
  { title: "Per-trade limit", copy: "The most one trade can spend, in dollars." },
  { title: "24-hour limit", copy: "The most the agent can spend across all trades in any 24 hours." },
  { title: "Buy only, or buy and sell", copy: "Selling stays off unless you turn it on, where it is available." },
  { title: "Maximum slippage", copy: "The most slippage a trade may allow. A trade set above it is refused." },
  { title: "Expiry", copy: "A grant can end after a set time. After that the agent cannot trade until you approve a new one." },
  { title: "Revoke anytime", copy: "Turn the grant off from Settings. The agent stops trading straight away." },
];

export const STOCK_LINKS = [
  { label: "Nvidia", href: "/app/stocks/nvidia" },
  { label: "Tesla", href: "/app/stocks/tesla" },
];

/** Rendered on the page and published as FAQPage structured data, so they must stay the same list. */
export const QUESTIONS = [
  { question: "What is an AI trading agent?", answer: "An AI agent that can research and place trades for you. On Oren it works with tokenized stocks on Solana, and it can only trade inside the limits on the grant you approve." },
  { question: "Can I use Claude as a trading agent?", answer: "Yes. Connect Claude, Cursor, Codex or Grok Bot on the Agents page. It can read Oren's stock research, and once you approve a trading grant it can place trades you ask for within those limits." },
  { question: "Does it work with crypto or only stocks?", answer: "Oren is built for tokenized stocks on Solana. These are tokens that track shares of a company. Trades settle on Solana in your wallet." },
  { question: "Can I trade with an agent today?", answer: "Yes. Connect an AI app such as Claude, Cursor, Codex or Grok Bot to Oren via MCP to research stocks and place trades you ask for within limits you approve. Autonomous agent trading on rules is rolling out with a waitlist." },
  { question: "Can the agent trade without limits?", answer: "No. A connected agent can place trades you ask for only within the limits you approve. As autonomous trading on rules rolls out, it will also require your approved rules to match before it trades. You can revoke access anytime." },
  { question: "When does it launch?", answer: "When it is ready. We are still testing it, so there is no date yet. People on the waitlist get invites first, in batches, in the order they joined." },
  { question: "What will you email me?", answer: "A link to confirm your spot, your invite when it is ready, and occasional updates about autonomous trading. Every email has a link to leave the list." },
];

/** WebPage, breadcrumbs and the visible FAQ for /autonomous. */
export function autonomousJsonLd() {
  const url = absoluteUrl(AUTONOMOUS_PATH);
  return {
    page: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: AUTONOMOUS_TITLE,
      description: AUTONOMOUS_DESCRIPTION,
      inLanguage: "en",
      isPartOf: { "@id": `${SITE_URL}/#website` },
    },
    breadcrumbs: breadcrumbJsonLd([{ name: SITE_NAME, path: "/" }, { name: "Autonomous", path: AUTONOMOUS_PATH }]),
    faq: faqJsonLd(QUESTIONS),
  };
}
