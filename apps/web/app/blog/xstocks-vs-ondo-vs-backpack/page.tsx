import Link from "next/link";
import { PostLayout, RichText, Table, plainText, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("xstocks-vs-ondo-vs-backpack");
export const metadata = postMetadata(post);

const INVESTOR = "https://www.investor.gov/introduction-investing/investing-basics/investment-products/tokenized-securities";
const SEC_STAFF = "https://www.sec.gov/newsroom/speeches-statements/corp-fin-statement-tokenized-securities-012826-statement-tokenized-securities";
const X_HOW = "https://docs.xstocks.fi/docs/how-xstocks-work";
const X_FAQ = "https://docs.xstocks.fi/docs/frequently-asked-questions";
const X_LEGAL = "https://docs.xstocks.fi/docs/product-legal-overview";
const ONDO_OVERVIEW = "https://docs.ondo.finance/ondo-stocks/overview";
const ONDO_LEGAL = "https://docs.ondo.finance/ondo-stocks/legal-and-regulatory";
const ONDO_ELIGIBILITY = "https://docs.ondo.finance/ondo-stocks/eligibility";
const ONDO_NOTES = "https://docs.ondo.finance/ondo-stocks/important-notes";
const ONDO_HOURS = "https://docs.ondo.finance/ondo-stocks/market-hours-and-trading-availability";
const ONDO_REDEEM = "https://docs.ondo.finance/ondo-stocks/investing-and-redeeming";
const BACKPACK_TOKEN = "https://support.backpack.exchange/backpack-securities/tokenized-securities";
const BACKPACK_ACCESS = "https://support.backpack.exchange/backpack-securities/eligibility-and-access";
const BACKPACK_BROKER = "https://support.backpack.exchange/backpack-securities/real-ownership-and-legal-framework";

const sections = [
  { id: "options", label: "The options" },
  { id: "compared", label: "Side by side" },
  { id: "xstocks", label: "xStocks" },
  { id: "ondo", label: "Ondo" },
  { id: "backpack", label: "Backpack" },
  { id: "share", label: "Owning the share" },
  { id: "choosing", label: "What to check" },
  { id: "on-oren", label: "On Oren" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "What is the difference between xStocks and Ondo tokenized stocks?",
    answer:
      `Both are debt instruments from a third-party issuer, backed by shares the issuer holds, with dividends reinvested and no vote at the company. xStocks are tracker certificates from Backed Assets (JE) Limited, redeemable with the issuer after KYC from $5,000 in stablecoins or in kind ([xStocks FAQ](${X_FAQ})). Ondo tokens are structured notes from Ondo Global Markets (BVI) Limited, redeemable for their value in USDon or USDC from $1, not for the share ([Ondo](${ONDO_REDEEM})).`,
  },
  {
    question: "Is a Backpack tokenized security the same as a Backpack brokerage holding?",
    answer:
      `No. [Backpack](${BACKPACK_TOKEN}) describes the token as a claim on an SPV that holds the shares, which trades on Solana. The brokerage holding is a separate product that Backpack calls a security entitlement under New York law, with cash dividends ([Backpack](${BACKPACK_BROKER})). You can convert the token into the brokerage holding through Backpack Securities, where you are eligible.`,
  },
  {
    question: "Which tokenized stock is best?",
    answer:
      "None is best for everyone, and this page is not a recommendation. The issuers differ in legal form, redemption terms, trading hours and who can hold or redeem. Read the issuer documents for where you live, and check the liquidity of the specific token before you trade.",
  },
  {
    question: "Do tokenized stocks pay dividends?",
    answer:
      `On xStocks, Ondo and Backpack tokens, dividends are reinvested rather than paid out as cash on the token. A Solana wallet may show this as a larger balance or a multiplier. Cash dividends are described only for [Backpack’s brokerage holding](${BACKPACK_BROKER}), not for its token.`,
  },
];

export default function XstocksVsOndoVsBackpack() {
  return (
    <PostLayout post={post} sections={sections} faq={faq.map((item) => ({ question: item.question, answer: plainText(item.answer) }))}>
      <p>There is more than one way to hold a stock as a token. On Solana, the three issuers you meet most are xStocks, Ondo Global Markets and Backpack Securities. Each says shares are held for its tokens, and each writes different terms for what you get, how you redeem and who can hold. This guide sets those terms side by side, with a link to the issuer page behind each one.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. It does not issue tokens, and it lists tokens from these issuers and others. Nothing here is a recommendation to buy any of them.</p>

      <h2 id="options">The options</h2>
      <p>The SEC’s <a href={INVESTOR}>Investor.gov</a> and a <a href={SEC_STAFF}>staff statement</a> describe a few models. A company can issue its own shares on a blockchain. A third party can hold shares and give you a token that records a claim on them. Or a third party can issue an instrument that only follows the price. xStocks, Ondo and Backpack are all third parties that say they hold the shares. Our guide to <Link href="/blog/what-are-tokenized-stocks">what tokenized stocks are</Link> covers those models in more depth.</p>
      <p>The baseline is owning the share at a broker. That is a different thing, and it comes last in this guide.</p>

      <h2 id="compared">Side by side</h2>
      <p>From each issuer’s own documents, checked on December 16, 2026.</p>
      <Table
        head={["", "xStocks", "Ondo Global Markets", "Backpack token"]}
        rows={[
          ["Issuer", "Backed Assets (JE) Limited", "Ondo Global Markets (BVI) Limited", "Backpack Securities, through an SPV"],
          ["What it is", "Tracker certificate, a debt instrument", "Structured note, a debt instrument", "Claim on an SPV that holds the shares"],
          ["Backing", "1:1 by the share, in segregated custody", "1:1 plus a buffer, at a broker-dealer", "Shares held by the SPV"],
          ["Dividends", "Reinvested, net of tax", "Reinvested, net of withholding", "Reinvested through an onchain multiplier"],
          ["Vote at the company", "No", "No", "Not described for the token"],
          ["Redeem for", "Stablecoins or the share, after KYC", "Value in USDon or USDC, not the share", "The brokerage shares, through Backpack Securities"],
          ["Redemption minimum", "$5,000", "$1", "Not stated on the token page"],
          ["Trading hours", "Can be 24/7, depending on the platform", "Generally 24/7 with pauses, not every asset", "24/7 on Solana"],
          ["Chains", "Solana and EVM chains", "Ethereum, BSC and Solana", "Solana"],
          ["Symbol on Oren", "Ends in x, such as NVDAx", "Ends in on, such as QQQon", "Varies"],
        ]}
      />
      <p>Fees charged by the issuers are left out on purpose. They change, and each issuer publishes its own.</p>

      <h2 id="xstocks">xStocks</h2>
      <p><a href={X_HOW}>xStocks</a> says each token is fully collateralized 1:1 by the underlying stock or ETF, held with a regulated custodian. The <a href={X_LEGAL}>legal overview</a> names the issuer, Backed Assets (JE) Limited, and calls each token a bearer debt instrument classified as a tracker certificate. It does not give shareholder voting rights.</p>
      <p>The <a href={X_FAQ}>xStocks FAQ</a> says dividends are reinvested net of applicable taxes, and that on Solana the larger balance is shown through Scaled UI. Retail users may redeem directly with the issuer after KYC, with a $5,000 minimum, in stablecoins or in the underlying shares through its in-kind flow. Issuance and redemption run on US market business days. Secondary trading can run 24/7, depending on the platform, and its price comes from supply and demand on that platform, not from the issuer.</p>
      <p>On Oren, xStocks symbols end in x. The <Link href="/app/stocks/nvidia">Nvidia page</Link> listed NVDAx on December 16, 2026.</p>

      <h2 id="ondo">Ondo Global Markets</h2>
      <p><a href={ONDO_LEGAL}>Ondo</a> calls its token a structured note, a debt instrument issued by Ondo Global Markets (BVI) Limited. It says each token is backed 1:1, plus a buffer, by the underlying securities and cash in transit, held through a regulated broker-dealer. A security agent holds a first-priority security interest in that collateral for token holders. Holders do not get shareholder voting rights.</p>
      <p>Holders can redeem for the then-value of the underlying assets. <a href={ONDO_REDEEM}>Ondo’s redemption page</a> says that is paid in USDon or USDC, with a $1 minimum. You do not redeem for the share. <a href={ONDO_OVERVIEW}>Ondo also says</a> one token does not always equal one share, because reinvested dividends add up over time.</p>
      <p>On hours, Ondo says its tokens generally trade 24/7, with exceptions. <a href={ONDO_HOURS}>Its hours page</a> describes trading from 8:05pm New York time on Sunday through 7:59pm on Friday when US markets are open, plus an Off-Hours session for a smaller set of assets over weekends and holidays. Ondo lists Ethereum, BSC and Solana. Eligibility is on <a href={ONDO_ELIGIBILITY}>its own page</a>.</p>
      <p>On Oren, Ondo symbols end in on. The <Link href="/app/stocks/invesco-qqq">Invesco QQQ page</Link> listed QQQon on December 16, 2026.</p>

      <h2 id="backpack">Backpack Securities</h2>
      <p><a href={BACKPACK_TOKEN}>Backpack</a> describes its tokenized security as a claim on an SPV that holds the underlying assets. It trades 24/7 on Solana. Dividends are reinvested through a rebase on the ex-dividend date: your token count stays the same, and an onchain multiplier goes up.</p>
      <p>Backpack also runs a separate brokerage product. There, <a href={BACKPACK_BROKER}>Backpack says</a> you hold a security entitlement under New York law and receive cash dividends in dollars on supported securities. It says shareholder voting is not currently available in that account. The token can be redeemed for real shares by converting it into that brokerage holding.</p>
      <p><a href={BACKPACK_ACCESS}>Backpack Securities</a> needs a verified Backpack account, and is not offered in every country. Its access page lists where.</p>

      <h2 id="share">Owning the share at a broker</h2>
      <p><a href={INVESTOR}>Investor.gov</a> measures tokens against a traditional share, with its voting, dividend and ownership rights. Bought at a broker, that share comes from the company, not from a third-party issuer. The tokens above are third-party instruments that track the share. They can trade outside exchange hours and sit in a Solana wallet, but the <a href={SEC_STAFF}>SEC staff statement</a> notes that a third-party token can expose you to that party’s bankruptcy, which a shareholder of the company would not necessarily face.</p>
      <p>A token’s price on Solana can also sit away from the share while the exchange is closed. <a href={ONDO_NOTES}>Ondo says</a> that during its Off-Hours session, liquidity is typically lower, spreads are typically wider, and the token price may move further from the underlying.</p>

      <h2 id="choosing">What to check before you pick one</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>The issuer name and token symbol on the stock page, not just the company name.</li>
        <li>Whether you are allowed to hold and redeem it where you live. Each issuer publishes its own list.</li>
        <li>What you can redeem for, and the minimum.</li>
        <li>How dividends show up in your wallet.</li>
        <li>The liquidity of that token, since a thin market can mean a worse price.</li>
      </ul>

      <h2 id="on-oren">How these look on Oren</h2>
      <p>Oren’s catalog lists tokens from all three issuers. A company has one stock page, and the page names the token and issuer Oren lists for it. That can change from one day to another. Our <Link href="/blog/tokenized-stocks-on-solana-list">list of tokenized stocks on Solana</Link> shows every page, and <Link href="/app/stocks/apple">Apple</Link>, <Link href="/app/stocks/tesla">Tesla</Link> and <Link href="/app/stocks/microsoft">Microsoft</Link> are good places to start.</p>
      <p>Start with the research on the page, or ask Oren about the company in chat. When you trade, it is a swap paid in USDC that you review in your wallet. The review shows the route, the amount and the fees. A 0.5% platform fee applies. If you use the wallet Oren sets up at email sign-in, Oren covers the network fee on trades you review in the app. With your own wallet, you pay the network fee in SOL. <Link href="/blog/how-to-buy-tokenized-stocks">How to buy tokenized stocks</Link> walks through each step.</p>
      <p>Agent trading inside limits you set is rolling out, with a <Link href="/autonomous">waitlist</Link>.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p><RichText text={item.answer} /></p>
        </div>
      ))}
      <p className="text-sm text-valley-muted">Checked on <time dateTime="2026-12-16">December 16, 2026</time>. The issuer pages, Investor.gov and the SEC staff statement linked above can change. Use the current page.</p>
    </PostLayout>
  );
}
