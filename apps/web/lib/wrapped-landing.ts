import type { WrappedHero } from "@/components/wrapped/wrapped-experience";

// The words on Oren Wrapped's landing pages. /wrapped covers both; /wrapped/crypto and
// /wrapped/stocks each answer one search ("crypto wrapped", "tokenized stocks wrapped")
// with their own copy, examples and questions, so neither is a copy of the main page.

export type WrappedLandingVariant = "all" | "crypto" | "stocks";

type Question = { question: string; answer: string };

export type WrappedLanding = {
  path: string;
  /** The page title, before the site name. */
  title: string;
  description: string;
  socialTitle: string;
  socialDescription: string;
  /** The web app's name in structured data. */
  appName: string;
  hero: WrappedHero;
  /** What the story shows, as short points with a line each. */
  features?: { heading: [string, string]; items: Array<{ title: string; body: string }> };
  gallery: { folder: string; items: Array<{ src: string; alt: string }> };
  questions: Question[];
};

const ADVICE: Question = {
  question: "Is this investment advice?",
  answer: "No. Wrapped looks back at how you traded. It doesn't tell you what to buy, and past results don't say anything about what comes next.",
};

const PRIVATE: Question = {
  question: "Does the card show dollar amounts?",
  answer: "No. A pasted address shows public counts: trades, your number one, fees in SOL and your trader type. Dollar amounts and X profiles are not on the card.",
};

const READS: Question = {
  question: "What does Oren read?",
  answer: "The public transaction history of the Solana address you paste, from January 1. Nothing is signed or sent, and Wrapped is free.",
};

const STOCK_GALLERY = [
  { src: "intro", alt: "2026, your year in stocks" },
  { src: "trades", alt: "128 trades this year" },
  { src: "top", alt: "Number one: NVIDIA" },
  { src: "month", alt: "Busiest month: April" },
  { src: "fees", alt: "0.091 SOL in network fees across 141 transactions" },
  { src: "rank", alt: "Top 8% of Oren traders by number of trades" },
  { src: "persona", alt: "Trader type: Swing Trader" },
  { src: "card", alt: "The Wrapped card" },
];

const CRYPTO_GALLERY = [
  { src: "intro", alt: "2026, your year in crypto" },
  { src: "trades", alt: "214 trades this year, one dot per trade" },
  { src: "top", alt: "Number one: Solana" },
  { src: "month", alt: "Busiest month: October" },
  { src: "clock", alt: "31% of trades after midnight" },
  { src: "fees", alt: "0.421 SOL in network fees across 388 transactions" },
  { src: "rank", alt: "Top 12% of Oren traders by number of trades" },
  { src: "persona", alt: "Trader type: Swing Trader" },
];

export const WRAPPED_LANDINGS: Record<WrappedLandingVariant, WrappedLanding> = {
  all: {
    path: "/wrapped",
    title: "Crypto and Tokenized Stock Wrapped 2026",
    description:
      "Crypto Wrapped and tokenized stock Wrapped for any Solana wallet. Oren plays back your 2026: your trades, your number one, your busiest month and the kind of trader you are, set to an original track.",
    socialTitle: "Oren Wrapped 2026: your year in trading",
    socialDescription: "Your trades, your number one and the kind of trader you are. Stocks or crypto, set to music.",
    appName: "Oren Wrapped",
    hero: {
      heading: ["Your year in trading,", "wrapped."],
      lead: "Crypto or tokenized stocks, from any Solana wallet: your trades, your number one, your busiest month and the kind of trader you are, set to an original track.",
    },
    gallery: { folder: "/wrapped/examples", items: STOCK_GALLERY },
    questions: [
      ADVICE,
      PRIVATE,
      {
        question: "Crypto or stocks?",
        answer: "Both. One scan finds your crypto swaps and your tokenized stock trades, and you choose which year to play. If you traded both, you get two Wrapped.",
      },
      READS,
    ],
  },
  crypto: {
    path: "/wrapped/crypto",
    title: "Crypto Wrapped 2026 for Solana Wallets",
    description:
      "Crypto Wrapped for any Solana wallet. See your 2026 played back: every swap, your most-traded token, your busiest month, the fees you paid and the kind of crypto trader you are. Free, nothing to sign.",
    socialTitle: "Crypto Wrapped 2026",
    socialDescription: "Every swap of your year on Solana, your number one token and the kind of trader you are. Set to music.",
    appName: "Oren Crypto Wrapped",
    hero: {
      heading: ["Your year in crypto,", "wrapped."],
      lead: "Crypto Wrapped for any Solana wallet: every swap of 2026, your number one token, your busiest month, the fees you paid and the kind of trader you are.",
      hand: [
        { src: "/wrapped/examples/crypto/top.jpg", alt: "Number one: Solana" },
        { src: "/wrapped/examples/crypto/month.jpg", alt: "Busiest month: October" },
        { src: "/wrapped/examples/crypto/clock.jpg", alt: "31% of trades after midnight" },
        { src: "/wrapped/examples/crypto/trades.jpg", alt: "214 trades this year" },
        { src: "/wrapped/examples/crypto/card.jpg", alt: "The Crypto Wrapped card" },
      ],
    },
    features: {
      heading: ["What's in your Crypto Wrapped.", "All of it read from your wallet's public history."],
      items: [
        { title: "Every swap", body: "Each token you swapped on Solana this year, one dot per trade, buys and sells in their real mix." },
        { title: "Your number one", body: "The token you traded most, SOL and memecoins included, with how many times you went back to it." },
        { title: "Your busiest month", body: "All twelve months side by side, with the one you couldn't stop trading lit up." },
        { title: "Your clock", body: "Crypto never closes. See how much of your trading happened after midnight or on a weekend." },
        { title: "Your fees", body: "The network fees you paid in SOL this year, and how many transactions they covered." },
        { title: "Your trader type", body: "Degen, Diamond Hands, Day Trader and more, from how long you held and how often you traded. Never from profit." },
      ],
    },
    gallery: { folder: "/wrapped/examples/crypto", items: CRYPTO_GALLERY },
    questions: [
      {
        question: "Which wallets work?",
        answer: "Any Solana address. Paste it in. Wrapped reads Solana only for now.",
      },
      {
        question: "Are memecoins counted?",
        answer: "Yes. Swaps between tokens count, memecoins included, and your number one can be any token you traded.",
      },
      READS,
      PRIVATE,
      ADVICE,
    ],
  },
  stocks: {
    path: "/wrapped/stocks",
    title: "Tokenized Stocks Wrapped 2026 (xStocks)",
    description:
      "Wrapped for tokenized stocks on Solana. See your 2026 in xStocks and other tokenized stocks: your trades, your number one stock, your busiest month and the kind of investor you are. Free, nothing to sign.",
    socialTitle: "Tokenized Stocks Wrapped 2026",
    socialDescription: "Your year in NVDAx, TSLAx and the rest: your trades, your number one stock and the kind of trader you are.",
    appName: "Oren Tokenized Stocks Wrapped",
    hero: {
      heading: ["Your year in stocks,", "wrapped."],
      lead: "Wrapped for tokenized stocks on Solana: your trades in NVDAx, TSLAx and the rest, your number one stock, your busiest month and the kind of trader you are.",
    },
    features: {
      heading: ["What's in your Stocks Wrapped.", "Your tokenized stock trades, read from your wallet."],
      items: [
        { title: "Every trade", body: "Each buy and sell of a tokenized stock this year, from xStocks like NVDAx and AAPLx to the rest of Oren's catalog." },
        { title: "Your number one", body: "The stock you traded most, with the runners-up behind it." },
        { title: "What you hold", body: "The stocks still in your wallet today, next to everything you traded." },
        { title: "Your busiest month", body: "All twelve months side by side, with your busiest one lit up." },
        { title: "Weekends and late nights", body: "Tokenized stocks trade around the clock. See how much of your year happened when the exchanges were closed." },
        { title: "Your trader type", body: "Diamond Hands, Swing Trader, High Conviction and more, from how you traded. Never from profit." },
      ],
    },
    gallery: { folder: "/wrapped/examples", items: STOCK_GALLERY },
    questions: [
      {
        question: "What are tokenized stocks?",
        answer: "Tokens on Solana that track a company's shares, such as xStocks. They sit in a Solana wallet and can be traded at any hour.",
      },
      {
        question: "Which tokenized stocks count?",
        answer: "The ones in Oren's catalog, including xStocks like NVDAx, TSLAx and AAPLx. Stablecoins and other cash-like tokens don't count as stocks.",
      },
      READS,
      PRIVATE,
      ADVICE,
    ],
  },
};
