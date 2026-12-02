import type { LucideIcon } from "lucide-react";
import { Bot, Fuel, Layers, MessagesSquare, Plug, Search, Send, Smartphone, Sparkles, TabletSmartphone, Wallet } from "lucide-react";

export type Stage = "shipped" | "now" | "next" | "later";

export type Level = {
  id: string;
  stage: Stage;
  title: string;
  icon: LucideIcon;
  /** Short state shown on the card, like "Shipped Nov 7" or "Waitlist open". */
  status: string;
  description: string;
  details?: string[];
  link?: { label: string; href: string };
};

export const STAGES: { id: Stage; title: string; note: string }[] = [
  { id: "shipped", title: "Shipped", note: "Live in Oren today." },
  { id: "now", title: "Building now", note: "In progress. Join the waitlist to get in early." },
  { id: "next", title: "Up next", note: "Planned. Details land before launch." },
  { id: "later", title: "Later", note: "Exploring. Plans may change." },
];

/** Shipped levels come from published changelog entries. Future levels carry no dates. */
export const LEVELS: Level[] = [
  {
    id: "drip", stage: "shipped", title: "Drip research", icon: MessagesSquare, status: "Shipped Nov 2",
    description: "Ask what people are saying about a stock and get bullish and bearish takes from Substack, X and podcasts.",
    link: { label: "Read the update", href: "/changelog/drip-on-oren" },
  },
  {
    id: "transfers", stage: "shipped", title: "Send cash and stocks", icon: Send, status: "Shipped Nov 3",
    description: "Transfer USDC, SOL and supported stock tokens to another Solana wallet, with the fee shown before you sign.",
    link: { label: "Read the update", href: "/changelog/transfer-stablecoins-and-stocks" },
  },
  {
    id: "mcp", stage: "shipped", title: "Oren in your AI client", icon: Plug, status: "Shipped Nov 7",
    description: "Connect Claude, Cursor, Codex or Grok Bot to your portfolio and trade from a conversation, within limits you set.",
    link: { label: "Connect an agent", href: "/agents" },
  },
  {
    id: "for-you", stage: "shipped", title: "Markets for you", icon: Sparkles, status: "Shipped Nov 14",
    description: "Pick the sectors you follow and discover stocks in a For You section on Markets.",
    link: { label: "Read the update", href: "/changelog/a-market-that-follows-you" },
  },
  {
    id: "wallet-login", stage: "shipped", title: "Solana wallet login", icon: Wallet, status: "Shipped Nov 22",
    description: "Sign in with a Solana wallet, and add an email to the same account whenever you want.",
    link: { label: "Read the update", href: "/changelog/solana-wallet-login" },
  },
  {
    id: "gas", stage: "shipped", title: "Gas covered", icon: Fuel, status: "Shipped Nov 25",
    description: "Oren covers the Solana network fee on eligible trades you review in Oren.",
    link: { label: "Read the update", href: "/changelog/gas-sponsorship" },
  },
  {
    id: "autonomous", stage: "now", title: "Autonomous trading", icon: Bot, status: "Waitlist open",
    description: "Set the rules. Your agent watches the market and trades only within them.",
    details: [
      "You approve explicit rules: which stocks, when to act and how much to spend.",
      "Every order, and every skipped one, comes with the rule behind it.",
      "Pause it, change a rule or revoke access anytime.",
    ],
    link: { label: "Join the waitlist", href: "/autonomous" },
  },
  {
    id: "tiers", stage: "next", title: "Subscription tiers", icon: Layers, status: "Planned",
    description: "Plans for people who research and trade more, with higher usage for agents and research.",
    details: ["Prices, allowances and any $OREN holder benefits are published before launch."],
  },
  {
    id: "seeker", stage: "next", title: "Oren on Seeker", icon: Smartphone, status: "Planned",
    description: "Oren as a mobile app in the Solana dApp Store on Seeker.",
    details: ["Research, trade and check on your agent from your phone."],
  },
  {
    id: "app-store", stage: "later", title: "Oren on the App Store", icon: TabletSmartphone, status: "Planned",
    description: "The Oren mobile app on iPhone through the App Store.",
  },
  {
    id: "crypto", stage: "later", title: "Crypto research", icon: Search, status: "Exploring",
    description: "Agent research on a curated set of non-meme crypto assets: utility, adoption, tokenomics, liquidity and risks.",
    details: ["Research first. Coverage is being evaluated."],
  },
];

export const ROADMAP_UPDATED = "Nov 29, 2026";
