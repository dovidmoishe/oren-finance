import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("claude-stock-research-oren");
export const metadata = postMetadata(post);

const sections = [
  { id: "what-you-get", label: "What Claude can do with Oren" },
  { id: "connect", label: "Connect Claude to Oren" },
  { id: "tools", label: "The tools Claude gets" },
  { id: "research", label: "Research stocks from Claude" },
  { id: "without-grant", label: "Trading without a grant" },
  { id: "grant", label: "Trading with a grant" },
  { id: "fees", label: "Fees" },
  { id: "prompts", label: "Example prompts" },
  { id: "autonomous", label: "Trading on rules" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Can I use Claude as an AI trading agent?",
    answer:
      "Yes, with Oren. Add Oren as a custom connector in Claude and sign in. Claude can then research tokenized stocks and prepare trades for you to review in Oren. If you approve a trading grant, it can place the trades you ask for within your limits.",
  },
  {
    question: "How do I connect Claude to Oren over MCP?",
    answer:
      "In Claude, open Settings, then Connectors, and choose Add custom connector. Name it Oren, paste https://api.oren.finance/mcp as the server URL, select Connect, sign in to Oren with your email and approve access. There is no API key to paste.",
  },
  {
    question: "Does Claude get my wallet key?",
    answer:
      "No. Claude signs in to Oren through your browser, and Oren never asks for your seed phrase or private key. Trades under a grant are signed by a limited signer that Oren checks against the terms you signed with your wallet.",
  },
  {
    question: "What limits can I set on a trading grant?",
    answer:
      "A dollar limit per trade, a dollar limit per rolling 24 hours, a price tolerance of up to 0.5%, and an expiry. Where selling is available, the grant shows whether it covers buy only or buy and sell. You can revoke it in Agent connections at any time.",
  },
  {
    question: "What happens if Claude asks for a trade above my limits?",
    answer:
      "It is not signed in the chat. Oren checks each trade against your grant right before signing. A trade that does not fit comes back to you to review and sign in Oren instead.",
  },
  {
    question: "Are there fees on trades Claude places?",
    answer:
      "Trades you review in Oren carry a 0.5% Oren fee, shown on the review screen. Trades an agent places under a trading grant do not include the Oren fee. Every trade on Solana still has a network fee.",
  },
  {
    question: "Can Claude trade for me on its own, without my asking?",
    answer:
      "Not yet. Today Claude places the trades you ask for. Agent trading on rules you write is still rolling out, and you can join the waitlist on the autonomous trading page.",
  },
];

export default function ClaudeStockResearchOren() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>You can use Claude for stock research and, if you allow it, as an AI trading agent for tokenized stocks on Solana. You connect Claude to Oren as a custom connector, sign in once, and Claude can look up stocks, read cited research and check your portfolio from the chat.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. It is built for research first, then for trades you make yourself or through an agent that stays inside limits you set. This guide covers the setup as it works today, the tools Claude gets, and how a trading grant keeps Claude’s trades in check.</p>

      <h2 id="what-you-get">What Claude can do with Oren</h2>
      <p>Oren runs an MCP server. MCP is the protocol Claude uses to call outside tools. Once Claude is connected, it can:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>search tokenized stocks by company name or ticker</li>
        <li>read a cited research report on one company</li>
        <li>read the portfolio of the wallet you approved when you connected</li>
        <li>check US market hours and the market calendar</li>
        <li>prepare a buy or a sell for you to review in Oren</li>
        <li>place the trades you ask for, if you have approved a trading grant</li>
      </ul>
      <p>Claude decides when to call each tool. You stay in charge of what it may do with money. If you are new to the idea, <Link href="/blog/what-is-an-ai-trading-agent">What is an AI trading agent?</Link> explains how agents work and where they go wrong.</p>

      <h2 id="connect">How to connect Claude to Oren</h2>
      <p>The setup on the <Link href="/agents">agents page</Link> takes three steps:</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>In Claude, open Settings, then Connectors, and choose Add custom connector.</li>
        <li>Name it Oren and paste the server URL: https://api.oren.finance/mcp</li>
        <li>Select Connect, sign in to Oren with your email, and approve access.</li>
      </ol>
      <p>There is no API key to paste. Claude opens Oren’s sign-in page in your browser, and you approve the connection there. Oren never asks for your seed phrase or private key. Agent connections use the wallet Oren sets up when you sign in with email.</p>
      <p>You can see and revoke every connected app in Agent connections in Oren. Revoking a connection ends that app’s access through it.</p>

      <h2 id="tools">The tools Claude gets</h2>
      <p>These are the tools Oren’s MCP server lists for a connected app. Which ones Claude sees depends on the access you approved.</p>
      <Table
        head={["Tool", "What it does"]}
        rows={[
          ["search_stocks", "Finds tokenized stocks by ticker or company name"],
          ["get_stock", "Gets the details for one stock"],
          ["get_stock_research", "Reads the cited research report for one stock, with SEC company facts when the issuer is verified"],
          ["get_portfolio", "Reads the portfolio of the wallet you approved"],
          ["is_market_open", "Checks whether the US stock market is open, and its hours for the day"],
          ["get_market_calendar", "Lists US trading days, holidays, early closes and official economic releases"],
          ["prepare_trade", "Prepares a USDC buy or a sell of a stock"],
          ["review_trade", "Gets the Oren review link for a prepared trade, where you sign it"],
          ["execute_trade", "Places a prepared trade under your active trading grant"],
          ["trade_status", "Checks whether a trade settled on Solana"],
        ]}
      />

      <h2 id="research">Research stocks from Claude</h2>
      <p>Claude stock research works best with narrow questions. Ask about one company and one thing at a time, then check the sources in the report. The research tool reads Oren’s cited report for a stock. It does not prepare or submit a trade.</p>
      <p>Oren works out scores and indicators by fixed rules, the same way every time. Claude explains them. It does not make them up, and neither it nor Oren knows where a price is going. A tokenized stock can also trade while the US stock market is closed, so is_market_open tells Claude about exchange hours, not whether a swap can go through.</p>
      <p>Good places to start are the stocks people ask about most, such as <Link href="/app/stocks/nvidia">Nvidia</Link>, <Link href="/app/stocks/tesla">Tesla</Link>, <Link href="/app/stocks/apple">Apple</Link> and <Link href="/app/stocks/microsoft">Microsoft</Link>. Each has its own page in Oren with a chart and a Research tab, so you can compare what Claude says with the page.</p>

      <h2 id="without-grant">Trading without a grant: you review each trade</h2>
      <p>Without a trading grant, Claude can still prepare a trade. It calls prepare_trade with the stock, buy or sell, and an amount: dollars of USDC for a buy, or a number of shares for a sell. Oren returns a link to review that exact trade. You open it, check the terms, and sign it yourself in Oren. Nothing is sent until you do.</p>
      <p>The review shows the terms of that exact trade before you sign, including the minimum you receive and the Oren fee. <Link href="/blog/how-to-buy-tokenized-stocks">How to buy tokenized stocks</Link> walks through that screen.</p>

      <h2 id="grant">Trading with a grant: Claude places trades inside your limits</h2>
      <p>A trading grant lets Claude place the trades you ask for in the chat. You set it up in Agent connections by turning on chat trading. You choose these terms:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>Per trade. The most a single trade may spend, in dollars.</li>
        <li>Per 24 hours. The most all trades may spend in any rolling 24 hours.</li>
        <li>Price tolerance. The maximum slippage from the quote, up to 0.5%.</li>
        <li>What the agent can do. Buy only, or buy and sell where selling is available.</li>
        <li>Expiry. The grant stops on its own after the time you pick, at most 72 hours.</li>
      </ul>
      <p>You then review the exact permission and confirm it in your wallet. Your wallet signs a message with those terms. This adds a limited signer to the wallet Oren set up for you, and Oren checks the signed terms before it accepts the grant. After that, you go back to your agent connection and approve trading within these limits.</p>
      <p>When you ask Claude for a trade, it calls prepare_trade. If the trade fits your grant, Claude calls execute_trade, and Oren checks it again right before signing. The check covers the per-trade and 24-hour limits, the price tolerance, whether sells are allowed, and that the transaction is a swap of the stock you asked for against USDC from your own wallet. If the price moves past your tolerance, the trade is not signed and Claude tells you. If a trade does not fit the grant, it comes back to you to review and sign in Oren.</p>
      <p>Claude cannot change the limits, pick a different wallet, or hand Oren some other transaction to sign. You can revoke the grant at any time in Agent connections. Revoking removes the signer from your wallet.</p>
      <p>Start small. Low limits and a short expiry let you see how Claude behaves before you give it more room.</p>

      <h2 id="fees">Fees</h2>
      <p>Trades you review in Oren carry a 0.5% Oren fee, paid in USDC and shown on the review screen before you sign. Oren covers the Solana network fee on those trades when you use the wallet Oren set up at email sign-in.</p>
      <p>Trades Claude places under a trading grant do not include the Oren fee. Oren’s checks reject a delegated trade whose route carries one. Every trade on Solana still has a network fee, and each one is public onchain.</p>

      <h2 id="prompts">Example prompts for Claude</h2>
      <p>Research questions:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>“Search Oren for Nvidia and read its research report. What drove revenue over the last four quarters, and which sources does the report cite?”</li>
        <li>“Compare what Oren’s research says about Apple and Microsoft. Keep it to facts from the reports.”</li>
        <li>“Is the US stock market open now? When is the next early close this month?”</li>
        <li>“Read my Oren portfolio. Which stocks do I hold, and how much of the total is Tesla?”</li>
      </ul>
      <p>Explicit trade requests:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>“Buy $20 of Nvidia with USDC on Oren, with 0.5% slippage.”</li>
        <li>“Prepare a $50 buy of Apple and give me the Oren review link. Do not place it.”</li>
        <li>“Sell 0.05 shares of my Tesla, then check whether the trade settled.”</li>
      </ul>
      <p>Give the stock, the side and the amount every time. “Buy some Tesla” leaves the amount open, so always say how much.</p>

      <h2 id="autonomous">Trading on rules is still on a waitlist</h2>
      <p>Today Claude places the trades you ask for. Agent trading on rules you write, where the agent acts on its own when your rules match, is still rolling out. You can join the waitlist on the <Link href="/autonomous">autonomous trading</Link> page.</p>
      <p>To learn what you are trading, read <Link href="/blog/what-are-tokenized-stocks">What are tokenized stocks?</Link> before you place a first trade.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. Tokenized stocks can lose value, and Claude can misread a request or a report. Limits cap how much an agent can spend. They do not protect you from losses. Nothing here is investment advice. Who can buy or hold a given token depends on the issuer and where you live. Only trade what you can afford to lose.</p>
    </PostLayout>
  );
}
