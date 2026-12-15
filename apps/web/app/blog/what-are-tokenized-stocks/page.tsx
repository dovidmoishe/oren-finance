import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("what-are-tokenized-stocks");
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
const ONDO_ACTIONS = "https://docs.ondo.finance/ondo-stocks/corporate-actions";
const ONDO_SECONDARY = "https://docs.ondo.finance/ondo-stocks/secondary-market-restrictions";
const ONDO_REDEEM = "https://docs.ondo.finance/ondo-stocks/investing-and-redeeming";
const BACKPACK_TOKEN = "https://support.backpack.exchange/backpack-securities/tokenized-securities";
const BACKPACK_ACCESS = "https://support.backpack.exchange/backpack-securities/eligibility-and-access";
const BACKPACK_BROKER = "https://support.backpack.exchange/backpack-securities/real-ownership-and-legal-framework";

const sections = [
  { id: "kinds", label: "Kinds of stock token" },
  { id: "what-you-get", label: "What you get" },
  { id: "who-can-buy", label: "Who can buy" },
  { id: "risks", label: "Risks" },
  { id: "on-oren", label: "Look at one on Oren" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Are tokenized stocks safe?",
    answer:
      `It depends on the issuer and where you live. You can lose money. The risks include the issuer itself, how any shares are held, a thin market, and a token price that moves away from the share while the stock exchange is closed. [Investor.gov](${INVESTOR}) and the issuer pages above describe these differences. This page is not a recommendation.`,
  },
  {
    question: "Are tokenized stocks legal?",
    answer:
      `It depends on the issuer and where you live. [Investor.gov](${INVESTOR}), written by SEC staff, says tokenized securities are securities and fall under US securities laws on that staff reading. The same page says it is not itself a rule. Each issuer publishes who may subscribe, acquire, or redeem, and the lists are not the same. A token you can see on Solana may still be one the issuer will not sell to you or redeem for you. Read the [xStocks legal overview](${X_LEGAL}), [Ondo’s eligibility page](${ONDO_ELIGIBILITY}), and [Backpack’s access page](${BACKPACK_ACCESS}), and the rules where you live.`,
  },
  {
    question: "Can you trade tokenized stocks 24/7?",
    answer:
      `Sometimes. It depends on the issuer and where you live. [xStocks](${X_FAQ}) says secondary trading can run 24/7, and that issuance and redemption do not. [Ondo](${ONDO_OVERVIEW}) says its tokens generally trade 24/7, with pauses, and that not every asset does. [Backpack](${BACKPACK_TOKEN}) says its tokenized securities trade 24/7 on Solana. An open swap on Solana is not the stock exchange being open. The token price can sit away from the share until that market reopens.`,
  },
  {
    question: "Do you get dividends on a tokenized stock?",
    answer:
      `It depends on the issuer and where you live. On the xStocks, Ondo, and Backpack tokens described above, the dividend is reinvested into more of the underlying. It is not paid to you as cash on the token. You do not get the company’s vote from an [xStocks](${X_LEGAL}) or [Ondo](${ONDO_LEGAL}) token. [Backpack’s token page](${BACKPACK_TOKEN}) does not describe a vote. Where Backpack describes cash dividends and voting, that is its [separate brokerage holding](${BACKPACK_BROKER}), and it says voting is not currently available in that account.`,
  },
];

function plain(text: string) {
  return text.replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1");
}

function RichText({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const label = match[1] ?? "";
    const href = match[2] ?? "";
    nodes.push(href.startsWith("/") ? <Link key={match.index} href={href}>{label}</Link> : <a key={match.index} href={href}>{label}</a>);
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

export default function WhatAreTokenizedStocks() {
  return (
    <PostLayout post={post} sections={sections} faq={faq.map((item) => ({ question: item.question, answer: plain(item.answer) }))}>
      <p>A tokenized stock is a token that stands for a stock or fund. <a href={INVESTOR}>Investor.gov</a> describes it as a financial instrument recorded as a crypto asset on a blockchain. On Solana it sits in a wallet. It may not carry the rights of the share. The issuer sets the backing and the rights.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. The catalog is where those tokens are listed. This page is about what the token is. It is not a suggestion to buy one.</p>

      <h2 id="kinds">Kinds of stock token</h2>
      <p><a href={INVESTOR}>Investor.gov</a> describes three models. The company can issue the share itself on a blockchain. In that case the token can carry the same voting, dividend, and ownership rights as a traditional share of that class. A third party can instead hold the shares and record your interest onchain. Or a third party can issue its own instrument, whose price follows a stock, without giving you the company’s rights.</p>
      <p>A <a href={SEC_STAFF}>staff statement from the SEC</a> draws the same line for third-party tokens. One model is custodial: the shares are held, and the token records an interest in them. The other is synthetic: the third party issues its own security, such as a linked note or a swap, and you have no rights against the company. The staff also note that a third-party token can expose you to that party’s bankruptcy, which a holder of the share would not necessarily face. The statement is a staff view. It says it is not a Commission rule.</p>
      <p>On December 9, 2026, Oren’s catalog included tokens from xStocks, Ondo Global Markets, and Backpack Securities. Those three are third-party issuers. The <Link href="/app/stocks/nvidia">Nvidia page</Link> listed a Backpack Securities token, not a share issued by Nvidia. The same company can have a different issuer on another day. Read the name on the page.</p>

      <h3>Backed by shares held for the token</h3>
      <p><a href={X_HOW}>xStocks</a> says each token is collateralized 1:1 by the underlying stock or ETF. The securities sit with regulated custodians, in segregated accounts, with no mixing between products. The issuer is Backed Assets (JE) Limited, and <a href={X_LEGAL}>xStocks calls the token a tracker certificate</a>.</p>
      <p><a href={ONDO_LEGAL}>Ondo</a> says each token is backed 1:1, plus a buffer, by the underlying securities and by cash in transit. A regulated broker-dealer holds them. The issuer is Ondo Global Markets (BVI) Limited. A security agent holds a first-priority interest in that collateral for token holders.</p>
      <p><a href={BACKPACK_TOKEN}>Backpack</a> says its tokenized security is a claim on an SPV that holds the underlying assets, and that the token can be redeemed for the brokerage shares it represents. The token sits in a Solana wallet. The shares do not.</p>

      <h3>A claim on a share</h3>
      <p>Shares can sit in custody and you can still hold a claim on the issuer, not the share.</p>
      <p>xStocks calls the token a bearer debt instrument. It gives economic exposure to the equity. It does not give shareholder voting rights. xStocks says holding the token is holding that instrument.</p>
      <p>Ondo calls the token a structured note, also a debt instrument. Holders can redeem for the value of the underlying assets, and they have that security interest. They do not have voting rights, shareholder information rights, or other shareholder rights from the company. <a href={ONDO_NOTES}>Ondo’s important notes</a> say the tokens are not themselves stocks, ETFs, or ADRs, and that holders have no right to hold or receive the underlying assets. <a href={ONDO_OVERVIEW}>Ondo also says</a> one token is not always worth one share. Dividends are reinvested, so over time a token can stand for more than one share, and its price can differ from the share price.</p>
      <p>Backpack’s token page calls the onchain product a tokenized claim. It sets that next to a traditional holding in a Backpack brokerage account, which <a href={BACKPACK_BROKER}>Backpack describes as a security entitlement</a> under New York law, with cash dividends. Those are two products. The token is not the brokerage holding unless you convert it.</p>

      <h3>A price tracker only</h3>
      <p>The synthetic model is the third kind. Investor.gov says a third party may issue a linked security or a derivative whose price moves with a referenced stock, and that you have no claims against the company that issued the stock. The rights can differ a great deal from owning the share. That description does not say the third party holds the share. If a token’s documents promise only that the price will follow, treat it as this kind. Do not infer backing from the ticker printed on it.</p>
      <p>xStocks, Ondo, and Backpack each say, on the pages linked above, that shares are held for their tokens. That is the custodial or collateralized claim, not a price tracker with nothing behind it. Another issuer can be different. The documents decide.</p>

      <h2 id="what-you-get">What you get, and what you do not</h2>
      <p>Owning the share at a broker and holding one of these tokens are different. Voting, dividends, and redemption are the three places it shows.</p>
      <Table
        head={["Point", "xStocks", "Ondo Global Markets", "Backpack token"]}
        rows={[
          ["What they call it", "Tracker certificate, a debt instrument", "Structured note, a debt instrument", "Tokenized claim on an SPV"],
          ["Shares", "Held 1:1 as collateral", "Held 1:1, plus a buffer", "Held by the SPV"],
          ["Dividend on the token", "Reinvested", "Reinvested", "Reinvested"],
          ["Redeem", "With the issuer, cash or in kind, from $5,000", "For the value, not the share", "For the brokerage shares"],
          ["Vote at the company", "No", "No", "Not described for the token"],
        ]}
      />
      <p>Voting. <a href={X_LEGAL}>xStocks</a> and <a href={ONDO_LEGAL}>Ondo</a> say the token does not give you a vote at the company. Backpack’s token page does not describe a vote. On the separate brokerage product, Backpack says shareholder voting is supported by the brokerage infrastructure and is not currently available in the account.</p>
      <p>Dividends. On these three tokens, the dividend is not paid to you as cash. <a href={X_FAQ}>xStocks reinvests it</a> into more of the same asset, net of applicable tax. On Solana the raw balance stays put, and a wallet that understands Scaled UI shows a larger balance. <a href={ONDO_ACTIONS}>Ondo reinvests dividends</a>, net of withholding, into the stock. On Solana a display multiplier can show that change. Ondo says the onchain balance does not change, and the economic exposure does not change just because the display does. <a href={BACKPACK_TOKEN}>Backpack uses the dividend to buy more shares</a> and raises an onchain multiplier on the ex-dividend date. Your token count stays the same. Each token then stands for more shares. Cash dividends in dollars are described for Backpack’s brokerage holding, not for the token.</p>
      <p>Redemption. <a href={X_FAQ}>xStocks says</a> a person can redeem with the issuer after know-your-customer checks. The issuer’s minimum is $5,000. Redemption can be in stablecoins or in the underlying shares through its in-kind flow. xStocks says retail users are allowed to redeem on those terms, and that most people use secondary markets instead. Issuance and redemption run on business days when the US market is open, normally 24 hours a day on those days. <a href={ONDO_REDEEM}>Ondo says</a> you redeem for value, in USDon, or in USDC when its swapper has the balance. The platform minimum is $1. You do not redeem for the share. <a href={ONDO_SECONDARY}>A secondary-market buyer</a> still has to pass Ondo’s checks, and Ondo can refuse a redemption. <a href={BACKPACK_TOKEN}>Backpack says</a> the token can be redeemed for the number of underlying shares it represents, by converting it into the brokerage holding. That conversion is a Backpack Securities deposit. <a href={BACKPACK_ACCESS}>Backpack Securities</a> requires a verified account and is limited to the regions on its access page.</p>

      <h2 id="who-can-buy">Who can buy</h2>
      <p>Each issuer publishes its own eligibility list. The lists are not the same, and they change. This page does not copy them. Read the issuer’s page for where you live.</p>
      <ul className="list-disc space-y-2 pl-5">
        <li><a href={X_LEGAL}>xStocks legal overview</a> and the <a href={X_FAQ}>xStocks FAQ</a></li>
        <li><a href={ONDO_ELIGIBILITY}>Ondo eligibility</a></li>
        <li><a href={BACKPACK_ACCESS}>Backpack Securities eligibility and access</a></li>
      </ul>
      <p>Buying from someone who already holds the token is not the same as the issuer selling it to you. <a href={X_HOW}>xStocks says</a> secondary trading does not go through the issuer, and that issuing or redeeming directly does require onboarding. The tokens can be transferred onchain. Distributors still have to follow the rules where they operate.</p>
      <p><a href={ONDO_SECONDARY}>Ondo says</a> a person who acquires a token on a secondary market is treated as representing that they are allowed to hold it under Ondo’s eligibility page. Ondo says prohibited persons have no rights under the offering documents. Buying or redeeming directly with Ondo requires its know-your-customer onboarding. Passing that check is also a condition of redemption, and Ondo can refuse.</p>
      <p>Backpack’s token can move from wallet to wallet. Its token page says so. Access to Backpack Securities, including the conversion between the token and the brokerage holding, follows the access page above.</p>
      <p>Oren does not set these lists. A token can show in a Solana wallet and still be one the issuer will not redeem for you.</p>

      <h2 id="risks">Risks</h2>
      <p>The issuer. You depend on the issuer and its documents, not only on the company in the ticker. The <a href={SEC_STAFF}>SEC staff statement</a> flags the third party’s bankruptcy as a risk a shareholder of the company does not necessarily have. <a href={X_LEGAL}>xStocks says</a> that if the issuer defaults, a security agent may take the collateral accounts, sell the securities, and distribute the proceeds under the prospectus. <a href={ONDO_SECONDARY}>Ondo says</a> what you are paid is limited to the collateral actually recovered, and that purchasers have no further recourse to the issuer. None of that is a promise that you receive the share.</p>
      <p>Custody. Where these issuers say the shares are held, they are held in the issuer’s custody structure. <a href={ONDO_LEGAL}>Ondo says</a> your name is not on the company’s share register. The shares are in the name of, or for the benefit of, the issuer. The token in your wallet is the onchain record of the instrument.</p>
      <p>Liquidity. <a href={X_FAQ}>xStocks says</a> the secondary price is supply and demand on each platform, and that the issuer does not set it. <a href={ONDO_SECONDARY}>Ondo says</a> it does not guarantee a secondary market, or enough liquidity to use one, and that the price at issuance and the secondary price can differ. A thin market can mean a worse price than the share, or no bid when you want to sell.</p>
      <p>Price gaps while markets are closed. <a href={X_FAQ}>xStocks says</a> secondary trading can run 24/7, depending on the platform, while issuance and redemption stay on US market business days. The secondary price does not have to match the last exchange print. <a href={ONDO_OVERVIEW}>Ondo says</a> its tokens generally trade 24/7, with pauses between sessions, around dividends and splits, on risk limits, and during maintenance. Not every Ondo asset trades 24/7. <a href={ONDO_HOURS}>Its hours page</a> describes trading from 8:05pm New York time on Sunday through 7:59pm on Friday when US markets are open, plus an Off-Hours session for a smaller set of assets over weekends and US market holidays. <a href={ONDO_NOTES}>During Off-Hours</a>, Ondo says liquidity is typically lower, spreads are typically wider, and the token price may move further from the underlying. When the main market reopens, the share price can differ from the last price while it was closed, and the token can move sharply. <a href={BACKPACK_TOKEN}>Backpack says</a> its tokenized securities trade 24/7 on Solana, and it describes that liquidity as onchain liquidity rather than the New York or Nasdaq market.</p>

      <h2 id="on-oren">How to look at one on Oren</h2>
      <p>Start with the research. <Link href="/app/markets">Open Markets</Link> to browse the catalog. <Link href="/app/stocks/nvidia">Open Nvidia</Link> for one company. On December 9, 2026, that page listed a Backpack Securities version. The issuer name is on the page. Another listing may be an xStocks token or an Ondo token. Read it before you do anything else. The same company name can mean a different token.</p>
      <p>The page shows a price, a chart, and liquidity. That price can differ from the quote you are asked to sign, and from the share’s last exchange price. xStocks and Ondo both say the secondary price is its own market. Treat the number on the page as a reading, and the review screen as the trade.</p>
      <p>A purchase on Oren is a swap paid in USDC. You review it in your wallet. The review shows the route, the amount, and the Oren fee. On a reviewed trade the Oren fee is 0.5%, separate from the network fee. Read both before you sign. With wallet review, nothing moves until you sign the transaction on that screen.</p>
      <p>You can ask Oren to research the stock and prepare an order for you to review. Agent trading, inside limits you set, is rolling out. It is on the <Link href="/autonomous">waitlist</Link>. You choose the limits. Each trade is checked against them before it is signed, and you can pause or revoke access.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p><RichText text={item.answer} /></p>
        </div>
      ))}
      <p className="text-sm text-valley-muted">Checked on <time dateTime="2026-12-09">December 9, 2026</time>. The issuer pages, Investor.gov, and the SEC staff statement linked above can change. Use the current page.</p>
    </PostLayout>
  );
}
