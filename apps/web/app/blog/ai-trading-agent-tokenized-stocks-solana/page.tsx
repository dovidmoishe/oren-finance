import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("ai-trading-agent-tokenized-stocks-solana");
export const metadata = postMetadata(post);

const sections = [
  { id: "connect", label: "Choose and connect an agent" },
  { id: "research", label: "Start with research" },
  { id: "trade", label: "Two ways to trade" },
  { id: "limits", label: "Trading grant checklist" },
  { id: "instructions", label: "Write clear trade requests" },
  { id: "autonomous", label: "Trading on rules" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Can I use an AI agent for trading without a grant?",
    answer:
      "Yes. The agent prepares the trade and gives you an Oren review link. You check the quote and sign in Oren if you want the trade to go through.",
  },
  {
    question: "What happens if a trade is over my grant limit?",
    answer:
      "Oren checks the limits before signing. A trade over the limit comes back for you to review and sign in Oren. The agent cannot raise the limit.",
  },
  {
    question: "How do I stop an AI trading agent from trading?",
    answer:
      "Open Agent connections in Oren and turn off chat trading to revoke the grant. You can also revoke the app’s connection to remove its access to Oren.",
  },
];

export default function AiTradingAgentTokenizedStocksSolana() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>Set up an AI trading agent for tokenized stocks on Solana by connecting it to Oren and asking a stock research question first. Oren is an AI terminal for tokenized stocks on Solana. You can use it to read cited research, then let a connected agent place trades you ask for inside limits you set.</p>
      <p><Link href="/blog/what-is-an-ai-trading-agent">What is an AI trading agent?</Link> explains how agents and bots work and where they can go wrong. This guide takes you from choosing a client to checking the permissions you sign. For Claude’s connector screens and tool list, see <Link href="/blog/claude-stock-research-oren">Claude for stock research and trading</Link>.</p>

      <h2 id="connect">Choose and connect an agent</h2>
      <p>Choose a client you already use and can check after it acts. Oren has setup steps for Claude, Cursor, Codex and Grok Bot on the <Link href="/agents#setup">agents page</Link>. Each connects through MCP, the protocol the client uses to call Oren’s tools.</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open the setup steps for your client and add the Oren connector.</li>
        <li>Follow the connection prompt, sign in to Oren with your email and approve the access shown. The connection uses the wallet Oren sets up at email sign-in. Keep your seed phrase and private key to yourself.</li>
        <li>Open <Link href="/settings/mcp">Agent connections</Link> in Oren to see which app has access. You can start researching before you set up any trading permission.</li>
      </ol>

      <h2 id="research">Start with research</h2>
      <p>Try “Find Nvidia in Oren, read its research report and show me the source for the latest revenue figure.” Open the source and check its reporting date. Then ask for the token symbol and issuer and compare them with About on the <Link href="/app/stocks/nvidia">Nvidia page</Link>. This checks whether the client can read both company research and token details before you ask it to trade.</p>

      <h2 id="trade">Two ways to trade with an AI agent</h2>
      <Table
        head={["Permission", "What happens when you ask for a trade"]}
        rows={[
          ["Without a trading grant", "The agent prepares the trade and returns an Oren review link. You review the quote and sign in Oren."],
          ["With a trading grant", "The agent can place the trades you ask for within the terms you signed. Oren checks those terms again before signing the trade."],
        ]}
      />
      <p>For a buy, fund the wallet with USDC on Solana. See <Link href="/blog/how-to-buy-tokenized-stocks">the buying walkthrough</Link> for the deposit and quote screens. Trades you review in Oren carry a 0.5% Oren fee. Oren covers the Solana network fee on those trades only when you use the wallet it sets up at email sign-in. With your own wallet, you pay the network fee in SOL. Trades placed under a grant carry a Solana network fee and no Oren fee.</p>

      <h2 id="limits">Trading grant checklist</h2>
      <p>In <Link href="/settings/mcp">Agent connections</Link>, turn on chat trading. Check these terms before signing the permission with your wallet.</p>
      <ul className="list-disc space-y-2 pl-5">
        <li><strong>Per trade.</strong> Set the most you want to allow for one trade, in dollars.</li>
        <li><strong>Per 24 hours.</strong> Set the total dollar cap across a rolling 24-hour window.</li>
        <li><strong>Price tolerance.</strong> Set the maximum slippage you accept on a quote, up to 0.5%.</li>
        <li><strong>Trade direction.</strong> Check whether the permission covers buy only or buy and sell. Selling depends on availability for your account.</li>
        <li><strong>Expiry.</strong> Pick an available duration. Timed grants can last at most 72 hours.</li>
      </ul>
      <p>Review the exact permission, sign it with your wallet and approve trading within those limits for your agent connection. If a trade exceeds a cap, it comes back for review in Oren. If the price moves past the permitted tolerance, the agent cannot sign the trade on that quote.</p>
      <p>To stop chat trading, go back to Agent connections and revoke the trading grant. To disconnect a client entirely, revoke its app connection there as well.</p>

      <h2 id="instructions">Write a trade request the agent can follow</h2>
      <p>Specify the company, buy or sell, the USDC amount for a buy or token quantity for a sell, and your price tolerance. Say whether you want the trade placed now under your grant or prepared for your review. For a first trade, fill in the amount and tolerance in this request. “Prepare a Nvidia buy for [amount] USDC with up to [tolerance]% slippage. Give me the Oren review link so I can sign it.”</p>
      <p>If the request depends on a price move, spell out the reference price, the size of the move, the time window and how much to sell. <Link href="/blog/sell-if-nvidia-crashes">“Sell if Nvidia crashes”</Link> shows what goes wrong when those details are left open.</p>

      <h2 id="autonomous">Trading on rules is still rolling out</h2>
      <p>A connected agent with a trading grant places trades you ask for. Rule-based autonomous trading, where an agent watches for a rule to match and acts inside your limits, is still rolling out. Join the <Link href="/autonomous">autonomous trading waitlist</Link>.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. An agent can misread a request or rely on an old report. Spending limits cap what it can trade. The token can still lose value. Only trade what you can afford to lose.</p>
    </PostLayout>
  );
}
