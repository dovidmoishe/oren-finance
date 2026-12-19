import { absoluteUrl, type CatalogStock, type ListedStock } from "./seo";
import { isPreListing, stockKind, stockLabel } from "./seo-stock";

export const MARKETS_TITLE = "Tokenized stock markets on Solana: browse and research";

export const MARKETS_DESCRIPTION =
  "Browse tokenized stocks and ETFs on Solana by issuer, volume and liquidity. Open any one to read AI research before you review a trade in your wallet.";

export const MARKETS_INTRO =
  "A tokenized stock is a token on Solana meant to track shares of a company or an ETF. An issuer creates the token and sets the terms for backing and redemption. Oren is an AI terminal for tokenized stocks on Solana. This page lists the ones you can open here, with the issuer, volume and liquidity. Open a name to read the research and the chart, then review any trade in your wallet. A 0.5% platform fee applies. Prices refresh regularly and can differ from the price at signing.";

export const MARKETS_FAQ = [
  {
    question: "What is a tokenized stock?",
    answer: "A tokenized stock is a token on Solana meant to track shares of a company or an ETF. An issuer creates the token and sets the terms for backing and redemption.",
  },
  {
    question: "Who can buy a tokenized stock?",
    answer: "Eligibility depends on the issuer of that token. Each issuer sets its own rules for who can buy, hold and redeem. Check that issuer's terms, and review the order in your wallet before you sign.",
  },
  {
    question: "How are prices shown?",
    answer: "Prices on this page refresh regularly. They can differ from the price you get at signing, because the market and the route can move. The amount you review in your wallet is the one that applies to that trade.",
  },
] as const;

export type DirectoryGroup = "Stocks" | "ETFs" | "Pre-IPO";

export const DIRECTORY_GROUPS: DirectoryGroup[] = ["Stocks", "ETFs", "Pre-IPO"];

/** Pre-IPO tokens use a pre-* id or a prestocks logo. ETFs and indexes share one group. */
export function stockDirectoryGroup(stock: CatalogStock): DirectoryGroup {
  if (isPreListing(stock.id) || (stock.logo ?? "").includes("/prestocks/")) return "Pre-IPO";
  const kind = stockKind(stock);
  if (kind === "ETF" || kind === "index") return "ETFs";
  return "Stocks";
}

export type DirectoryLink = ListedStock & { group: DirectoryGroup };

/** Visible directory order: group, then company name. */
export function directoryLinks(listed: ListedStock[]): DirectoryLink[] {
  return listed
    .map((entry) => ({ ...entry, group: stockDirectoryGroup(entry.stock) }))
    .sort((a, b) => {
      const group = DIRECTORY_GROUPS.indexOf(a.group) - DIRECTORY_GROUPS.indexOf(b.group);
      if (group !== 0) return group;
      return stockLabel(a.stock.name, a.stock.ticker).localeCompare(stockLabel(b.stock.name, b.stock.ticker));
    });
}

/** About a dozen names for the home page, busiest markets first. */
export function popularStocks(listed: ListedStock[], count = 12): ListedStock[] {
  return [...listed]
    .sort((a, b) => {
      const volume = (b.stock.volumeUsd ?? 0) - (a.stock.volumeUsd ?? 0);
      if (volume !== 0) return volume;
      return (b.stock.liquidityUsd ?? 0) - (a.stock.liquidityUsd ?? 0);
    })
    .slice(0, count);
}

/** ItemList of the links on the page, plus the questions printed under them. */
export function marketsJsonLd(stocks: { slug: string; name: string; ticker: string }[]) {
  const faq = {
    "@type": "FAQPage",
    mainEntity: MARKETS_FAQ.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
  const list = stocks.length === 0 ? [] : [{
    "@type": "ItemList",
    name: "Tokenized stocks on Solana",
    itemListElement: stocks.map((stock, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: stockLabel(stock.name, stock.ticker),
      url: absoluteUrl(`/app/stocks/${encodeURIComponent(stock.slug)}`),
    })),
  }];
  const graph: { "@type": string; itemListElement?: { url: string }[] }[] = [...list, faq];
  return { "@context": "https://schema.org", "@graph": graph };
}
