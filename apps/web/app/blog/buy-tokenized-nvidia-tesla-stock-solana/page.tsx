import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("buy-tokenized-nvidia-tesla-stock-solana");
export const metadata = postMetadata(post);

const sections = [
  { id: "tokens", label: "What the tokens track" },
  { id: "research", label: "Research Nvidia and Tesla" },
  { id: "trade", label: "Buying, selling and costs" },
  { id: "agent", label: "Buying through an agent" },
  { id: "risk", label: "Single-stock risks" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "How do I buy tokenized Nvidia or Tesla stock on Solana?",
    answer:
      "Add USDC on Solana, open Nvidia or Tesla in Oren and check the token symbol and issuer. Enter a USDC amount, review the quote and sign the swap in your wallet.",
  },
  {
    question: "What are the token symbols for Nvidia and Tesla?",
    answer:
      "NVDA and TSLA are the stock tickers. The xStocks symbols are NVDAx and TSLAx. Ondo uses NVDAon and TSLAon. Check About on the stock page for the token and issuer Oren shows.",
  },
  {
    question: "Can I sell tokenized Nvidia or Tesla for USDC?",
    answer:
      "Choose Sell on the stock page and enter the token amount. If a route is available, review the minimum USDC you would receive and sign if you accept the terms.",
  },
];

export default function BuyTokenizedNvidiaTeslaStockSolana() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>If you want to buy tokenized Nvidia stock or tokenized Tesla stock, start with the company research and check which token you would get. Oren is an AI terminal for tokenized stocks on Solana. You can research Nvidia and Tesla with AI, then trade yourself or ask a connected agent to trade inside limits you set.</p>

      <h2 id="tokens">What the Nvidia and Tesla tokens track</h2>
      <p>A tokenized Nvidia stock is a Solana token designed to track Nvidia shares. A tokenized Tesla stock is designed to track Tesla shares. You hold the token in your wallet. The issuer sets the terms for backing, dividends and redemption. The token does not make you a shareholder with voting rights at Nvidia or Tesla.</p>
      <Table
        head={["Company", "Share ticker", "xStocks", "Ondo"]}
        rows={[
          [<Link key="nvidia" href="/app/stocks/nvidia">Nvidia</Link>, "NVDA", "NVDAx", "NVDAon"],
          [<Link key="tesla" href="/app/stocks/tesla">Tesla</Link>, "TSLA", "TSLAx", "TSLAon"],
        ]}
      />
      <p>The <Link href="/blog/tokenized-stocks-on-solana-list">Solana stock list</Link> explains the suffixes. xStocks symbols end in x and <a href="https://ondo.finance/ondo-stocks">Ondo symbols</a> end in on. Open About on the company page to see the token and issuer Oren lists, then check the token again in your quote. Issuers can offer different terms for exposure to the same stock.</p>

      <h2 id="research">Research Nvidia and Tesla before buying</h2>
      <p>Sign in and open Research on the company page. For Nvidia, ask Oren what drove data center revenue in the latest filing and which risks management disclosed. For Tesla, ask how vehicle sales and pricing affected its automotive margins. Open the cited sources and check which reporting period each answer covers.</p>
      <p>Then look at Outlook and the chart for the token, and check its liquidity before choosing a trade size. A company filing tells you about the business. The token’s liquidity tells you how much your swap might move the price. You can use the same research process for <Link href="/app/stocks/apple">Apple</Link>, <Link href="/app/stocks/microsoft">Microsoft</Link> or <Link href="/app/stocks/amazon">Amazon</Link>. Our guide on <Link href="/blog/how-to-use-ai-for-stock-research">how to use AI for stock research</Link> walks through each step.</p>

      <h2 id="trade">Buying, selling and costs</h2>
      <p>Sign in, add USDC on Solana and open the company page. Choose Buy, enter the USDC amount and get a quote. Check the token, price impact and minimum received, then review and sign if the terms work for you. For each screen, see <Link href="/blog/how-to-buy-tokenized-stocks">how to buy tokenized stocks on Solana</Link>.</p>
      <p>To sell, choose Sell and enter how many tokens to swap back to USDC. Check the minimum USDC you would receive. A thin market can give you a worse quote when you sell, even if you had no trouble buying.</p>
      <p>Trades you review in Oren carry a 0.5% Oren fee, shown on the review screen. Oren covers the Solana network fee on those trades only when you use the wallet it sets up at email sign-in. With your own wallet, you pay the network fee in SOL.</p>

      <h2 id="agent">Buying through an agent</h2>
      <p>A connected agent can read Oren’s research first. You can review and sign the buy yourself, or sign a trading grant that lets the agent place the trades you ask for inside your limits. Say which company, how much USDC to spend and what price tolerance you accept. The <Link href="/blog/ai-trading-agent-tokenized-stocks-solana">AI trading agent setup guide</Link> covers the permission and how to revoke it.</p>
      <p>A phrase like <Link href="/blog/sell-if-nvidia-crashes">“sell if Nvidia crashes”</Link> leaves the size, timing and trigger open. That article shows how the same phrase can lead to different orders. Agent trading on rules is still rolling out, with a <Link href="/autonomous">waitlist</Link>.</p>

      <h2 id="risk">Single-stock risks</h2>
      <p>Nvidia can move sharply after earnings, changes in demand for its chips or changes in export rules. Tesla can move on vehicle sales reports, price changes or shifts in margins. Holding both still leaves you exposed to two individual companies. The token adds issuer and liquidity risk, and its price can move away from the share price when the exchange is closed.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. Both the share and its token can lose value. Check the issuer’s terms and whether you can hold the token in your country. Only trade what you can afford to lose.</p>
    </PostLayout>
  );
}
