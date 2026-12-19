import Link from "next/link";
import { DIRECTORY_GROUPS, directoryLinks, type DirectoryLink } from "@/lib/seo-directory";
import { getIndexableStocks } from "@/lib/seo-data";
import { xstockLogoSymbol } from "@/lib/seo-stock-facts";
import { stockDisplayName } from "@/lib/seo-stock";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("tokenized-stocks-on-solana-list");
export const metadata = postMetadata(post);

const sections = [
  { id: "what", label: "What a tokenized stock is" },
  { id: "list", label: "The list" },
  { id: "symbols", label: "Reading the symbols" },
  { id: "issuers", label: "Who issues them" },
  { id: "pre-ipo", label: "Pre-IPO tokens" },
  { id: "research", label: "Research one on Oren" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Which tokenized stocks are on Solana?",
    answer:
      "Many large US companies and some ETFs have tokenized versions on Solana, from issuers such as xStocks, Ondo Global Markets and Backpack Securities. The table on this page lists the ones you can open on Oren, grouped into stocks, ETFs and pre-IPO tokens, with a link to each page.",
  },
  {
    question: "What is the xStocks list?",
    answer:
      "xStocks is one issuer of tokenized stocks. Its tokens use the company ticker with an x on the end, such as NVDAx for Nvidia. This page shows the xStocks symbol where Oren's catalog has one. The issuer's own site has its full list.",
  },
  {
    question: "Is a tokenized stock the same as a share?",
    answer:
      "No. It is a token issued by a third party that tracks a share. The issuer sets the backing, the dividend treatment and who can redeem. Voting rights at the company are usually not included.",
  },
  {
    question: "How often does this list change?",
    answer:
      "The list is rebuilt from Oren's catalog every few hours. A name is listed once its token has a quoted price or a deep enough market, and the issuer behind a company can change. Open the stock page to see which token Oren lists today.",
  },
];

function stockHref(slug: string) {
  return `/app/stocks/${encodeURIComponent(slug)}`;
}

function StockTable({ links }: { links: DirectoryLink[] }) {
  return (
    <Table
      head={["Company", "Ticker", "xStocks symbol", "Page"]}
      rows={links.map((link) => [
        stockDisplayName(link.stock.name),
        <span key="ticker" className="font-mono">{link.stock.ticker}</span>,
        xstockLogoSymbol(link.stock.logo) ?? <span key="symbol" className="text-valley-muted">None named</span>,
        <Link key="page" href={stockHref(link.slug)}>Open {stockDisplayName(link.stock.name)}</Link>,
      ])}
    />
  );
}

// The blog renders per request. The catalog reads behind this list are cached for hours,
// so new listings appear without a deploy and an API outage shows the Markets link.
export default async function TokenizedStocksOnSolanaList() {
  const links = directoryLinks(await getIndexableStocks());
  const groups = DIRECTORY_GROUPS.map((group) => ({ group, links: links.filter((link) => link.group === group) })).filter((section) => section.links.length > 0);
  const count = (group: string) => groups.find((section) => section.group === group)?.links.length ?? 0;
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>This is the list of tokenized stocks you can open on Oren, with the company, the ticker, the xStocks symbol where there is one, and a link to each stock page. It is built from Oren’s catalog, so it changes as tokens are listed. There are no prices here. Each stock page shows its own.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. You research a company first, and an agent can then trade inside limits you set.</p>

      <h2 id="what">What a tokenized stock is</h2>
      <p>A tokenized stock is a token on Solana that tracks a share of a company or an ETF. A third-party issuer creates it and sets the terms: what backs it, what happens to dividends, and who can redeem it. It usually does not carry a vote at the company. Our guide to <Link href="/blog/what-are-tokenized-stocks">what tokenized stocks are</Link> goes through the kinds, the rights and the risks.</p>

      <h2 id="list">The list</h2>
      {links.length > 0 ? (
        <>
          <p>Oren lists <strong>{links.length}</strong> tokenized stocks, ETFs and pre-IPO tokens: {count("Stocks")} stocks, {count("ETFs")} ETFs and index funds, and {count("Pre-IPO")} pre-IPO tokens. Each name appears once, under the listing with the deepest market. Names are sorted by company within each group.</p>
          {groups.map((section) => (
            <section key={section.group} aria-labelledby={`list-${section.group}`}>
              <h3 id={`list-${section.group}`}>{section.group === "ETFs" ? "ETFs and index funds" : section.group} ({section.links.length})</h3>
              <StockTable links={section.links} />
            </section>
          ))}
        </>
      ) : (
        <p>The list could not be loaded just now. <Link href="/app/markets">Open Markets</Link> to browse every tokenized stock Oren lists, grouped into stocks, ETFs and pre-IPO tokens.</p>
      )}
      <p>“None named” in the xStocks column means Oren’s catalog does not name an xStocks symbol for that company. There may still be a token from Ondo, Backpack or another issuer, and the stock page names it.</p>

      <h2 id="symbols">Reading the symbols</h2>
      <p>The ticker is the company’s stock ticker, such as NVDA for Nvidia. The token on Solana has its own symbol, chosen by its issuer. In Oren’s catalog, xStocks symbols end in x, such as NVDAx on the <Link href="/app/stocks/nvidia">Nvidia page</Link>, and Ondo symbols end in on, such as QQQon on the <Link href="/app/stocks/invesco-qqq">Invesco QQQ page</Link>.</p>
      <p>Two tokens with the same ticker can come from different issuers with different terms. When you open a page, read the issuer name and the token symbol before anything else. The same company can be listed with a different issuer on another day.</p>

      <h2 id="issuers">Who issues them</h2>
      <p>Oren does not issue tokens. The catalog includes tokens from xStocks, Ondo Global Markets and Backpack Securities, among others. Each says shares are held for its tokens, and each sets its own rules for dividends, redemption and who can buy. Our comparison of <Link href="/blog/xstocks-vs-ondo-vs-backpack">xStocks, Ondo and Backpack</Link> sets those terms side by side, with links to each issuer’s documents.</p>

      <h2 id="pre-ipo">Pre-IPO tokens</h2>
      <p>The pre-IPO group, with names such as <Link href="/app/stocks/openai">OpenAI</Link>, <Link href="/app/stocks/anthropic">Anthropic</Link> and <Link href="/app/stocks/spacex">SpaceX</Link>, is different. These companies are private, so there is no exchange price to track. The tokens come from outside issuers, not from the companies, and can have less liquidity than large listed stocks. The <Link href="/blog/pre-ipo-tokenized-stocks-solana">pre-IPO tokens guide</Link> explains what Oren shows and how to research these companies. Our guide on <Link href="/blog/how-to-buy-tokenized-stocks">how to buy tokenized stocks</Link> walks through the purchase.</p>

      <h2 id="research">Research one on Oren</h2>
      <p>Open a name from the list. The stock page shows a chart, liquidity, an outlook with technical details and news, and research on the company. Its About tab names the token and its issuer. Pages such as <Link href="/app/stocks/tesla">Tesla</Link>, <Link href="/app/stocks/apple">Apple</Link> and <Link href="/app/stocks/microsoft">Microsoft</Link> work the same way. You can also ask Oren questions about a company in chat, or check upcoming economic releases on the <Link href="/app/calendar">calendar</Link>. Our guide on <Link href="/blog/how-to-use-ai-for-stock-research">how to use AI for stock research</Link> walks through it.</p>
      <p>When you trade, it is a swap paid in USDC that you review in your wallet. The review shows the route, the amount and the fees. A 0.5% platform fee applies. If you use the wallet Oren sets up at email sign-in, Oren covers the network fee on trades you review in the app. With your own wallet, you pay the network fee in SOL. Prices on a page can differ from the price at signing, so treat the review screen as the trade.</p>
      <p>Agent trading inside limits you set is rolling out. Join the <Link href="/autonomous">waitlist</Link> to try it.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}
    </PostLayout>
  );
}
