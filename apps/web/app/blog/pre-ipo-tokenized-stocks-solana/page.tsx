import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("pre-ipo-tokenized-stocks-solana");
export const metadata = postMetadata(post);

const sections = [
  { id: "tokens", label: "What a pre-IPO token is" },
  { id: "list", label: "Pre-IPO tokens on Oren" },
  { id: "research", label: "Research a private company" },
  { id: "pricing", label: "Pricing and liquidity" },
  { id: "buy", label: "How to buy and who can hold them" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Can I buy Anduril, Figure AI or Anthropic stock on an exchange?",
    answer:
      "These companies are private, so their shares have no public exchange listing. Oren lists pre-IPO tokens from outside issuers. Owning one does not give you a share in the company.",
  },
  {
    question: "What OpenAI tokenized stock does Oren show?",
    answer:
      "Oren shows T-OpenAI from Tessera and marks it as not redeemable. It is a pre-IPO token issued outside OpenAI. Read the issuer’s terms before trading.",
  },
  {
    question: "Does a pre-IPO token turn into a share if the company goes public?",
    answer:
      "An IPO does not automatically turn a token into a share. Read the issuer’s terms to see how it handles an IPO and whether the token offers any redemption rights.",
  },
];

export default function PreIpoTokenizedStocksSolana() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>If you are looking for Anduril stock, Figure AI stock, Anthropic stock or an OpenAI tokenized stock, start by checking what the pre-IPO token represents. Oren is an AI terminal for tokenized stocks on Solana. You can use AI to research the company and the token, then trade yourself or ask a connected agent to trade inside limits you set.</p>

      <h2 id="tokens">What a pre-IPO token is</h2>
      <p>A private company’s shares have no public exchange listing. A pre-IPO token is created by an outside issuer to give exposure under terms that issuer defines. The company itself does not issue the token, and owning it does not give you a share of the company. Check what backs the token, whether you can redeem it and what the terms say about an IPO or acquisition.</p>

      <h2 id="list">Pre-IPO tokens on Oren</h2>
      <p>Markets groups these names under Pre-IPO. The <Link href="/blog/tokenized-stocks-on-solana-list">full Solana stock list</Link> shows the catalog as it changes. Open About on each company page to check the token symbol and issuer before you trade.</p>
      <Table
        head={["Company", "What Oren shows"]}
        rows={[
          [<Link key="anduril" href="/app/stocks/anduril">Anduril</Link>, "ANDURIL"],
          [<Link key="anthropic" href="/app/stocks/anthropic">Anthropic</Link>, "ANT"],
          [<Link key="figure-ai" href="/app/stocks/figure-ai">Figure AI</Link>, "FIGUREAI"],
          [<Link key="openai" href="/app/stocks/openai">OpenAI</Link>, "T-OpenAI from Tessera, marked as not redeemable"],
          [<Link key="spacex" href="/app/stocks/spacex">SpaceX</Link>, "SPCX"],
        ]}
      />
      <p>Figure Technology Solutions (FIGR) is a separately listed company in the Stocks group. Figure AI is a separate private company in the Pre-IPO group.</p>

      <h2 id="research">Research a private company with AI</h2>
      <p>Open the company page, read the research available there and use Ask Oren for a narrow question. For Figure AI, ask which deployments the company has announced and which are confirmed by customers. For Anthropic, ask what the latest reported funding round says and which figures are estimates. Open the sources and check their dates.</p>
      <p>Private companies typically disclose less than listed companies. AI can summarize announcements and reporting, but it cannot fill gaps in private financial statements, verify undisclosed deal terms or tell you when an IPO will happen. Check the issuer’s own terms for what the token gives you. The <Link href="/blog/how-to-use-ai-for-stock-research">AI stock research guide</Link> explains how to check sources.</p>

      <h2 id="pricing">Pricing and liquidity</h2>
      <p>There is no public share price to compare with the token quote. A funding round may value a different class of shares and reflect terms the token holder does not get. Treat the quote as a price for the token itself.</p>
      <p>A thin market can move even on a modest order. The chart shows where the token traded, while your quote shows what is available for your order size. Check liquidity, price impact and minimum received. It may be harder to sell later, especially if buyers leave the market.</p>

      <h2 id="buy">How to buy and who can hold them</h2>
      <p>Check the issuer’s eligibility rules for your country first. If you are eligible and a swap route is available, open the company page, enter a USDC amount and review the quote before signing. The <Link href="/blog/how-to-buy-tokenized-stocks">tokenized stocks buying guide</Link> walks through funding, the quote screen and the fees.</p>
      <p>Trades you review in Oren carry a 0.5% Oren fee. Oren covers the Solana network fee on trades you review in the app only when you use the wallet Oren sets up at email sign-in. With your own wallet, you pay the network fee in SOL.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. A company can stay private indefinitely. A token can lose value, become hard to sell or have limited redemption rights. Eligibility depends on the issuer and your country. Only trade what you can afford to lose.</p>
    </PostLayout>
  );
}
