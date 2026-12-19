import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("what-is-an-ai-trading-agent");
export const metadata = postMetadata(post);

const sections = [
  { id: "what-it-is", label: "What an AI trading agent is" },
  { id: "bots", label: "Agents and trading bots" },
  { id: "research", label: "What it can do for research" },
  { id: "risks", label: "The risks" },
  { id: "limits", label: "Why your limits matter" },
  { id: "solana", label: "Tokenized stocks on Solana" },
  { id: "claude", label: "Using Claude or another agent" },
  { id: "on-oren", label: "How Oren does it" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "What is an AI trading agent?",
    answer:
      "It is a language model with tools. It can research stocks and, if you allow it, place trades for you. It decides which tool to use from your instructions, so the limits on what it may do matter as much as the model.",
  },
  {
    question: "Can an AI trading agent lose money?",
    answer:
      "Yes. It can misread an instruction or act on bad data, and the market can move against any trade. Limits cap how much it can spend per trade and per 24 hours. They do not prevent losses.",
  },
  {
    question: "Can I use Claude as a trading agent with Oren?",
    answer:
      "Yes. Connect Claude to Oren and it can research stocks and prepare trades for you to review. If you approve a trading grant, it can place the trades you ask for within your limits.",
  },
  {
    question: "Can an agent trade more than my limit?",
    answer:
      "No. Oren checks each trade against your per-trade and 24-hour limits right before it is signed. A trade above them waits for you to review in Oren instead.",
  },
];

export default function WhatIsAnAiTradingAgent() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>An AI trading agent is software built on a language model that can look things up, reason about what it finds, and act in a market for you, such as placing a buy or a sell. The useful part is the reading. The risky part is the acting. This guide explains how these agents work, where they go wrong, and why the limits you set matter more than the model you pick.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. You research a company first, and a connected agent can then trade inside limits you set. The last section shows how that works today and what is still rolling out.</p>

      <h2 id="what-it-is">What an AI trading agent is</h2>
      <p>An agent is a language model with tools. A chat model on its own can only write text. Give it tools and it can search a list of stocks, read a research report, check a portfolio, or prepare an order. The agent decides which tool to call, reads the result, and decides what to do next.</p>
      <p>So an AI agent stock trader is not one program with a single strategy built in. It is a model following your instructions, step by step, with whatever access you have given it. That makes two questions important. What tools does it have? And what is it allowed to do with them?</p>
      <p>Most people use an agent for analysis long before they let it near money. An AI agent for stock market analysis can pull a company’s filings, compare a few numbers, and lay out the case for and against in plain words. Placing a trade is a separate permission, and it should be.</p>

      <h2 id="bots">How it differs from a rule-based trading bot</h2>
      <p>Trading bots have been around for a long time. A classic bot runs fixed rules that a person wrote: buy when the price crosses a moving average, sell after a 5% drop, repeat. It does exactly what the code says. It cannot read a news story, it cannot explain its choice, and it cannot do anything outside its rules.</p>
      <p>AI agent stock trading works from language instead. You can ask a loose question, such as whether a stock has fallen further than its sector this month, and the agent works out the steps. That flexibility is the point, and it is also the problem. A bot fails in ways you can predict. An agent can misread an instruction, fill a gap with a guess, or act on a sentence you meant as a passing thought. Our post on <Link href="/blog/sell-if-nvidia-crashes">“sell if Nvidia crashes”</Link> shows how one vague sentence can turn into five different trades.</p>
      <Table
        head={["", "Rule-based bot", "AI trading agent"]}
        rows={[
          ["Instructions", "Code", "Plain language"],
          ["Behavior", "The same every time", "Can change with wording and data"],
          ["Explains itself", "No", "Yes, in words that can be wrong"],
          ["Typical failure", "The rule stops fitting the market", "It reads you wrong or trusts bad data"],
        ]}
      />
      <p>The practical answer is to use each for what it does well. Let the agent do the reading and the explaining. Keep the money side bound by fixed limits that the agent cannot change.</p>

      <h2 id="research">What it can do for research</h2>
      <p>This is where most of the value is today. Good AI stock research is less about predictions and more about saving reading time. Connected to Oren, an agent can:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>find a stock by company name or ticker</li>
        <li>read a research report on one company, with its sources cited</li>
        <li>pull company facts from SEC filings, where the issuer is verified</li>
        <li>check your portfolio before it suggests anything</li>
        <li>check whether the US stock market is open, and the market calendar</li>
      </ul>
      <p>Used as an AI stock research tool, an agent helps most when you ask narrow questions and check the sources it gives. “What did revenue do over the last four quarters, and where does that number come from?” is a better prompt than “Is this a good stock?”</p>
      <p>In Oren, scores and indicators are worked out by fixed rules, the same way every time. The language model explains them. It does not make them up. That split matters, because a model that invents an indicator sounds just as sure of itself as one that reads a real one.</p>

      <h2 id="risks">The risks</h2>
      <p>Wrong reads. A model can misread a filing, mix up two companies with similar names, or state a number that is not in the source. The answer reads smoothly either way.</p>
      <p>Bad or old data. An agent is only as good as what its tools return. A report can be out of date. A tokenized stock’s price can sit away from the share price while the stock exchange is closed.</p>
      <p>Overtrading. An agent with nothing in its way can trade far more often than you would. Each trade has costs, and many small trades add up.</p>
      <p>Prompt mistakes. “Buy some Tesla” leaves the amount, the price, and the timing open. The agent will fill those in for you. A typo in a number is just as risky.</p>
      <p>Keys and permissions. Some setups hand an agent a wallet’s private key, or an exchange key with no ceiling. If the agent, the app, or the computer it runs on is compromised, so is the money. Text the agent reads, such as a web page, can also contain instructions written to steer it.</p>
      <p>Market risk. An agent does not remove the normal risk of holding a stock. Prices fall, and a well-reasoned trade can still lose money.</p>

      <h2 id="limits">Why the limits you set matter</h2>
      <p>A model can be wrong in ways you cannot predict, so the safety has to sit outside the model. On Oren, a connected agent trades through a trading grant. You choose its terms in your browser and sign them with your wallet. A grant has these limits:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>A per-trade limit in dollars. A single trade above it is refused.</li>
        <li>A 24-hour limit in dollars, counted over a rolling 24 hours, including trades that have not settled yet.</li>
        <li>A price tolerance. An order that allows more slippage than you set is refused.</li>
        <li>Buy only, or buy and sell. Where selling is available, you choose whether the agent may sell.</li>
        <li>An expiry. A grant can run for a set number of hours and then stops on its own.</li>
        <li>Revoke at any time. Open Agent connections and revoke the app.</li>
        <li>Stocks in Oren’s catalog only, traded against USDC. The agent cannot pick a different wallet or hand Oren some other transaction to sign.</li>
      </ul>
      <p>Oren’s server checks these right before a trade is signed, not only when you set them. If a trade does not fit, it is not signed. A trade above your limits waits for you to review it in Oren instead. The agent never gets your wallet key, and it cannot change the limits. Only you can, by signing new terms.</p>
      <p>Start small. Low limits and a short expiry let you see how an agent behaves before you give it more room.</p>

      <h2 id="solana">AI agents for tokenized stocks on Solana</h2>
      <p>A tokenized stock is a token on a blockchain that tracks a real share or fund. On Solana it sits in a wallet like any other token, and you trade it by swapping it against a stablecoin such as USDC. The issuer decides how the token is backed, what rights it carries, and who may buy it. <Link href="/blog/what-are-tokenized-stocks">What are tokenized stocks?</Link> covers the details.</p>
      <p>Much of the talk about Solana AI trading agents is about crypto: agents that trade new tokens, move funds between DeFi apps, or copy other wallets. An AI trading agent for crypto uses the same kind of tools, but the assets, the trading hours, and the risks are different.</p>
      <p>Oren focuses on tokenized stocks. You think in companies, like <Link href="/app/stocks/nvidia">Nvidia</Link>, <Link href="/app/stocks/tesla">Tesla</Link>, or <Link href="/app/stocks/apple">Apple</Link>, and Oren finds the tradable token behind the name. Trades settle on Solana, so each one is public onchain. Whether a given token is open to you depends on the issuer and where you live.</p>

      <h2 id="claude">Using Claude or another AI trading agent</h2>
      <p>You do not need a new app to try this. Oren connects to agents you may already use, including Claude, Cursor, Codex, and Grok Bot. Your agent app opens Oren’s sign-in page, you sign in and approve what it can do, and Oren never asks for your seed phrase or private key. <Link href="/agents">Connect an agent</Link> to see the steps.</p>
      <p>With Claude as your AI trading agent, it works like this. Without a trading grant, Claude can read your portfolio, look up stocks, read research, and prepare a buy or a sell. You review and confirm each one in Oren before anything is sent. With a trading grant, Claude can place the trades you ask for, inside the limits you signed. Anything over those limits comes back to you for review. <Link href="/blog/claude-stock-research-oren">Claude for stock research and trading</Link> covers the setup, the tools Claude gets, and example prompts.</p>
      <p>The same rules apply whichever agent you connect. The limits belong to the grant, not to the model. Use the <Link href="/blog/ai-trading-agent-tokenized-stocks-solana">AI trading agent setup guide</Link> to connect your client and check each permission before signing.</p>

      <h2 id="on-oren">How Oren does it</h2>
      <p>Oren starts with research. You look a company up, read the report and its sources, and check the token’s price and liquidity. When you want to act, you can review a trade yourself in the app, or ask a connected agent to place it inside your limits.</p>
      <p>The next step is agent trading on rules, which we call <Link href="/autonomous">autonomous trading</Link>. You write the rules, the agent acts only when they match, and every trade still has to fit your per-trade and 24-hour limits. It is still in testing and rolling out in batches to people on the waitlist. There is no launch date yet.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. Tokenized stocks can lose value, and an agent can be wrong. Limits cap how much an agent can spend. They do not protect you from losses. Who can hold a given token depends on the issuer and where you live. Only trade what you can afford to lose.</p>
    </PostLayout>
  );
}
