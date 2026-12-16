import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("how-to-use-ai-for-stock-research");
export const metadata = postMetadata(post);

const sections = [
  { id: "what-ai-does", label: "What AI is good at" },
  { id: "step-1", label: "1. Ask a question" },
  { id: "step-2", label: "2. Read the stock page" },
  { id: "step-3", label: "3. Get a cited brief" },
  { id: "step-4", label: "4. Follow the news" },
  { id: "step-5", label: "5. Check the calendar" },
  { id: "step-6", label: "6. Set an alert" },
  { id: "elsewhere", label: "Claude and the terminal" },
  { id: "to-a-trade", label: "From research to a trade" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "Can AI pick stocks for me?",
    answer:
      "It can help you research them, but it should not be the one deciding. Use it to gather filings, news and price data, and to explain what the numbers mean. On Oren, scores come from fixed formulas over market data, and the language model explains them. It does not invent indicators, and nothing it writes is investment advice.",
  },
  {
    question: "Is AI stock research accurate?",
    answer:
      "It is only as good as its sources. A model can misread a filing or repeat an old headline. Prefer answers that show their sources, such as a company brief with links or figures taken from SEC filings, and open the source when a number matters.",
  },
  {
    question: "Does Oren show earnings dates?",
    answer:
      "Not as a calendar. The Oren calendar covers US market hours, holidays and official economic releases such as CPI and jobs reports. For a company's earnings, the Research tab on a stock page shows revenue, net income, operating margin and growth from its SEC filings, and you can ask Oren for a cited brief on what drives them.",
  },
  {
    question: "Can an AI agent trade for me on Oren?",
    answer:
      "Agent trading inside limits you set is rolling out, with a waitlist. You choose the limits, such as a dollar cap per trade and per 24 hours and an expiry, and each trade is checked against them before it is signed. You can revoke access at any time.",
  },
];

export default function HowToUseAiForStockResearch() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>AI is useful for stock research when you treat it as a fast research assistant, not an oracle. It can pull a company’s filings, summarize the news, explain a chart and lay out the case for and against. It cannot tell you what a stock will do next. This guide walks through a practical routine, using the research tools in Oren as the example.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. You research a company first, and an agent can then trade inside limits you set. Most of what follows works without trading at all.</p>

      <h2 id="what-ai-does">What AI is good at, and what it is not</h2>
      <Table
        head={["Good at", "Not good at"]}
        rows={[
          ["Gathering filings, headlines and price data in one place", "Predicting prices"],
          ["Explaining a number, such as RSI or an operating margin", "Knowing anything newer than its sources"],
          ["Laying out the bull and bear case side by side", "Telling you how much risk you can take"],
          ["Answering follow-up questions in plain words", "Being right every time"],
        ]}
      />
      <p>The safest pattern is numbers from data, words from the model. On Oren, scores and technical readings come from fixed formulas over market data. The language model explains them. It does not make up indicators.</p>

      <h2 id="step-1">1. Start with a question, not a ticker</h2>
      <p>Open any page in the app and use <strong>Ask Oren</strong>, the chat panel at the side. You need to sign in with a wallet to use it. Ask what you actually want to know, such as “how has Nvidia moved this month compared with AMD?” or “which large tech names have the strongest trend right now?”.</p>
      <p>Behind the chat, Oren calls tools rather than answering from memory. It can search the catalog, read a stock’s details and chart, fetch recent headlines, run a technical read, and rank stocks by an opportunity score built from momentum, trend and trading activity. That ranking is a screen, not a recommendation. Read why a name scored well before you take it further.</p>

      <h2 id="step-2">2. Read the stock page</h2>
      <p>Every stock has a page, such as <Link href="/app/stocks/nvidia">Nvidia</Link> or <Link href="/app/stocks/microsoft">Microsoft</Link>. Above the tabs you see the price, the 24-hour change, volume, liquidity and a chart. The tabs hold the research.</p>
      <Table
        head={["Tab", "What it shows", "Sign-in"]}
        rows={[
          ["Outlook", "An opportunity score out of 100, a risk label, trend, momentum and volatility, technical details such as RSI, MACD and support and resistance, the latest news, and holders", "Not needed"],
          ["Research", "Oren’s read with cited news, and company figures from SEC filings: revenue, net income, operating margin and growth", "Needed"],
          ["Alerts", "Price alerts by email", "Needed"],
          ["About", "The token, its symbol, its issuer and its Solana mint address", "Not needed"],
        ]}
      />
      <p>Start with About. A tokenized stock is a token from a third-party issuer that tracks the share, and the issuer sets its terms. Our guide to <Link href="/blog/what-are-tokenized-stocks">what tokenized stocks are</Link> explains the differences, and the <Link href="/blog/tokenized-stocks-on-solana-list">full list of tokenized stocks on Solana</Link> links every page.</p>
      <p>Then read Outlook and Research together. Outlook tells you how the token has traded. Research tells you how the company is doing. When the two disagree, that is usually the interesting part.</p>

      <h2 id="step-3">3. Get a cited company brief</h2>
      <p>Ask Oren for a brief on a company, for example “give me a brief on <Link href="/app/stocks/amazon">Amazon</Link>: business, latest earnings, main risks”. The brief is researched on the web and comes back with its sources. Open the ones behind any number you plan to rely on.</p>
      <p>For earnings, use two things together. The Research tab shows the reported figures from SEC filings, quarter by quarter. The brief adds context on what drove them. Neither is a forecast.</p>

      <h2 id="step-4">4. Follow the news</h2>
      <p><Link href="/app/explore">Explore</Link> shows trending market stories without signing in. Signed in, it adds a For you list: an AI picks up to eight stories about what you hold, chosen only from the articles it was given. Each stock page also has its own latest news on the Outlook tab.</p>
      <p>Every story has an Ask Oren button that sends it to the chat. Use it to ask what a headline means for the company, and whether the market has already moved on it. Headlines are not sentiment scores, and Oren does not treat them as one.</p>

      <h2 id="step-5">5. Check the calendar</h2>
      <p>The <Link href="/app/calendar">calendar</Link> shows US market hours, exchange holidays and early closes, and official US economic releases such as Fed decisions, CPI, the jobs report, PPI, GDP and retail sales. Each release shows the previous and actual values from the agency that publishes it. There are no forecasts or consensus estimates. Signed in with a verified email, you can ask for a reminder 15 minutes before a release.</p>
      <p>This matters for tokenized stocks because they can trade when the exchange is closed. A big release, or a weekend, can leave the token price away from the share until the market reopens.</p>

      <h2 id="step-6">6. Set a price alert</h2>
      <p>Research often ends with “not yet”. On the Alerts tab of a stock page, set a price above or below the current one, and Oren emails you when it is crossed. You can come back to the research then, instead of watching the chart.</p>

      <h2 id="elsewhere">Research from Claude or the terminal</h2>
      <p>You can use the same research outside the app. Connect Claude to Oren over MCP and it can search stocks, read a stock’s details and its cited research report, check whether the market is open, and read the calendar. <Link href="/blog/claude-stock-research-oren">Claude stock research with Oren</Link> shows the setup and every tool. Other agents, such as Cursor and Codex, are on the <Link href="/agents">agents page</Link>.</p>
      <p>In a terminal, the <code>oren-finance</code> package opens a stock’s chart and signals with <code>oren NVDA</code>, and <code>oren ask</code> starts a chat with Oren’s agent. The terminal never signs a trade. A trade becomes a request you review and sign in your Oren wallet.</p>

      <h2 id="to-a-trade">From research to a trade, inside your limits</h2>
      <p>When the research holds up, you can trade from the stock page. A purchase is a swap paid in USDC that you review in your wallet before you sign. The review shows the route, the amount and the fees. Trades you review in Oren carry a 0.5% platform fee. If you use the wallet Oren sets up at email sign-in, Oren covers the network fee on those trades. With your own wallet, you pay it in SOL. <Link href="/blog/how-to-buy-tokenized-stocks">How to buy tokenized stocks</Link> covers each step.</p>
      <p>Agent trading inside limits you set is rolling out. You choose the limits: a dollar cap per trade, a cap per rolling 24 hours, a price tolerance and an expiry. Each trade is checked against them right before it is signed, and you can revoke access at any time. A trade above your limits waits for you to review instead. Join the <Link href="/autonomous">waitlist</Link>, and read <Link href="/blog/what-is-an-ai-trading-agent">what an AI trading agent is</Link> for how limits keep one in check.</p>
      <p>Whatever you use, the decision stays yours. Tokenized stocks can lose value, and a model can be wrong. Pick a name you already follow, such as <Link href="/app/stocks/palantir">Palantir</Link>, and run the routine: read the page, ask for a brief, check the calendar, and write down what would change your mind.</p>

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
