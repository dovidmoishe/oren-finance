import Link from "next/link";
import { PostLayout, Table, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("how-to-buy-tokenized-stocks");
export const metadata = postMetadata(post);

const sections = [
  { id: "what-you-buy", label: "What you are buying" },
  { id: "before", label: "Before you start" },
  { id: "sign-in", label: "1. Sign in" },
  { id: "add-usdc", label: "2. Add USDC" },
  { id: "research", label: "3. Open a stock and research it" },
  { id: "review", label: "4. Review and confirm" },
  { id: "costs", label: "What it costs" },
  { id: "agents", label: "Buying through an agent" },
  { id: "private", label: "OpenAI and other private companies" },
  { id: "questions", label: "Questions" },
];

const faq = [
  {
    question: "How do I buy tokenized stocks on Solana with Oren?",
    answer:
      "Sign in with your email or a Solana wallet, add USDC on the Solana network, open a stock page, enter an amount and get a quote. Review the quote, then confirm the buy and sign it in your wallet.",
  },
  {
    question: "What do I pay with?",
    answer:
      "You pay in USDC on Solana. The deposit screen in Oren shows your deposit address and asks you to send only native USDC on the Solana network.",
  },
  {
    question: "What fees are there?",
    answer:
      "Trades you review in Oren carry a 0.5% Oren fee, paid in USDC and shown on the review screen. Oren covers the Solana network fee on those trades when you use the wallet Oren sets up at email sign-in. With your own wallet, you pay the network fee in SOL.",
  },
  {
    question: "Can I buy OpenAI stock on Oren?",
    answer:
      "Not shares issued by OpenAI. Oren lists a pre-IPO token from an outside issuer, Tessera, that is meant to track OpenAI. It is not a share of the company and does not come from OpenAI. Read the issuer’s terms before you buy.",
  },
  {
    question: "Can anyone buy tokenized stocks?",
    answer:
      "No. Each issuer decides who may buy and hold its tokens, and rules differ by country. Whether you can buy a given token depends on the issuer and where you live.",
  },
  {
    question: "Can an AI agent buy tokenized stocks for me?",
    answer:
      "Yes, if you allow it. Connect an agent such as Claude and approve a trading grant, and it can place the trades you ask for within your per-trade and 24-hour limits. Agent trading on rules you write is still rolling out with a waitlist.",
  },
];

export default function HowToBuyTokenizedStocks() {
  return (
    <PostLayout post={post} sections={sections} faq={faq}>
      <p>To buy tokenized stocks on Solana with Oren, you sign in, add USDC to your wallet, open the stock you want, and review a quote before you confirm. The whole trade settles in your own wallet on Solana. This guide walks through each step as it works in the app today, what each screen shows, and what it costs.</p>
      <p>Oren is an AI terminal for tokenized stocks on Solana. It is built for reading about a company first, then acting yourself or through an agent that trades inside limits you set. So the steps below start with research, not with the buy button.</p>

      <h2 id="what-you-buy">What you are buying</h2>
      <p>A tokenized stock is a token on Solana meant to track a share of a company or a fund. An issuer creates the token and sets the terms: how it is backed, what rights it carries, and who may buy it. You hold the token in a wallet, not a share at a broker. <Link href="/blog/what-are-tokenized-stocks">What are tokenized stocks?</Link> covers how backing and redemption work.</p>
      <p>On Oren you pick a company, like <Link href="/app/stocks/nvidia">Nvidia</Link>, <Link href="/app/stocks/tesla">Tesla</Link>, or <Link href="/app/stocks/apple">Apple</Link>, and Oren finds the token behind the name. Some companies have more than one token from different issuers. The stock page shows the token symbols, so you can see which one you would get. See how to <Link href="/blog/buy-tokenized-nvidia-tesla-stock-solana">buy tokenized Nvidia and Tesla stock</Link> for a closer look at those two names.</p>

      <h2 id="before">Before you start</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>Check that you may hold the token. Whether you can buy depends on the issuer and where you live.</li>
        <li>Have USDC you can send on the Solana network, from an exchange or another wallet.</li>
        <li>Decide how much you are willing to lose. A tokenized stock can fall like any stock.</li>
      </ul>

      <h2 id="sign-in">Step 1: Sign in</h2>
      <p>Choose Sign in in Oren. There are two ways in:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>Email. Enter your email address, and Oren emails you a one-time code. Enter the code and choose Verify and sign in. Oren then sets up a Solana wallet for your account.</li>
        <li>A Solana wallet. Connect a Solana wallet you already use, such as Phantom or another one installed in your browser.</li>
      </ul>
      <p>Both work for buying. The difference shows up in network fees, covered below in <a href="#costs">what it costs</a>.</p>

      <h2 id="add-usdc">Step 2: Add USDC</h2>
      <p>Purchases on Oren are paid in USDC. Open the account menu and choose Deposit. Oren shows your deposit address and a QR code. Copy the address, or scan the code, and send USDC to it from an exchange or another wallet.</p>
      <p>Read the warning on that screen before you send. It asks you to send only native USDC on the Solana network, because other assets or networks may result in lost funds. It also suggests keeping a little SOL for transfer fees, which you need if you later send tokens out of your wallet. When the USDC arrives, the deposit screen says the funds were received.</p>

      <h2 id="research">Step 3: Open a stock and research it</h2>
      <p><Link href="/app/markets">Markets</Link> lists the tokenized stocks Oren covers, grouped into stocks, ETFs and pre-IPO companies. Each one has its own page at an address like /app/stocks/nvidia. Search by company name or ticker, or follow a link like the ones in this guide.</p>
      <p>A stock page has a price chart, a trade ticket, and tabs for Outlook, Research, Alerts and About. The Research tab opens Oren’s research desk, with market data and cited views on the company. You need to be signed in to load it. The page also shows the token’s liquidity, which tells you roughly how much can trade before the price moves against you.</p>
      <p>You can also ask Oren’s AI. Open Ask Oren and ask about the company: how revenue has changed, what the filings say, or how the token has traded. Ask narrow questions and check the sources it cites. The AI explains scores and indicators that Oren works out by fixed rules. It does not make them up, and it does not know where the price is going.</p>

      <h2 id="review">Step 4: Review and confirm the trade</h2>
      <p>The trade ticket sits next to the chart. Make sure Buy is selected, then enter how much USDC you want to pay. The ticket shows what you would receive. Choose Get quote, and once a quote is loaded the button changes to Review quote.</p>
      <p>The review screen lists the terms of that exact trade before anything is signed:</p>
      <Table
        head={["Line", "What it tells you"]}
        rows={[
          ["You pay", "The USDC amount you are spending"],
          ["Minimum received", "The fewest tokens you accept, after slippage"],
          ["Slippage", "How far the price may move before the trade fails"],
          ["Route", "Where the swap is filled on Solana"],
          ["Oren fee", "The platform fee, as a percent and in USDC"],
          ["Estimated network fee", "The Solana fee for the transaction"],
          ["Quote expiry", "How long this quote stays valid"],
        ]}
      />
      <p>Quotes expire after a short time. Oren refreshes the quote while you review, and if the price moves too far from what you saw, it tells you the price moved and that nothing was signed or submitted. If price impact is high, the screen warns you before you sign.</p>
      <p>When the terms look right, choose Confirm buy and sign the transaction in your wallet. The trade settles on Solana, so it is public onchain. The tokens land in your wallet, and the trade shows up on your Activity page.</p>
      <p>If you would rather wait for a price, the ticket also has a Limit order switch. You set a price, and the order fills only if the market reaches it. Funds for the order stay in a Jupiter Trigger order account until it fills or you cancel.</p>

      <h2 id="costs">What it costs</h2>
      <p>Trades you review in Oren carry a 0.5% Oren fee, paid in USDC. It appears as its own line on the review screen, as a percent and as a USDC amount, so you see it before you sign.</p>
      <p>Every Solana transaction also has a network fee. If you signed in with email and trade from the wallet Oren set up for you, Oren covers the network fee on trades you review in the app. If you connected your own wallet, your wallet pays the network fee in SOL. Either way, you still need SOL to send tokens out of your wallet later.</p>
      <p>The price you pay also depends on liquidity. A large order in a thinly traded token can fill at a worse price, which is why the review shows price impact and the minimum you will receive.</p>

      <h2 id="agents">Buying through an agent</h2>
      <p>You can also buy through an AI agent you already use. Oren connects to Claude, Cursor, Codex and Grok Bot. <Link href="/agents">Connect an agent</Link> and it can read Oren’s stock research and your portfolio.</p>
      <p>Without a trading grant, an agent can prepare a buy for you to review and confirm in Oren, through the same review screen as above. With a trading grant, it can place the trades you ask for within the limits you sign with your wallet: a per-trade limit, a 24-hour limit, a maximum slippage, buy only or buy and sell, and an expiry. You can revoke the grant at any time. <Link href="/blog/what-is-an-ai-trading-agent">What is an AI trading agent?</Link> explains how those limits work and why they matter, and <Link href="/blog/claude-stock-research-oren">using Claude for stock research and trading</Link> walks through the Claude setup.</p>
      <p>Agent trading on rules you write, where the agent acts on its own when your rules match, is still rolling out. You can join the waitlist on the <Link href="/autonomous">autonomous trading</Link> page.</p>

      <h2 id="private">Can you buy OpenAI stock? Private companies on Oren</h2>
      <p>Many people search for how to buy OpenAI stock, or shares of other private companies. OpenAI is private, so its shares do not trade on a stock exchange. What Oren lists is a pre-IPO token from an outside issuer. At the time of writing, the Pre-IPO group on Markets includes <Link href="/app/stocks/openai">OpenAI</Link>, Anthropic and <Link href="/app/stocks/spacex">SpaceX</Link>.</p>
      <p>These tokens are not shares issued by the company, and the company does not issue them. For OpenAI, the token Oren shows is T-OpenAI from Tessera, and Oren’s data marks it as not redeemable. The issuer sets what the token tracks and what it gives you, so read its terms first. Pre-IPO tokens can trade with less liquidity than large listed stocks, and there is no exchange price for the company to compare them with.</p>
      <p>If a private company is not on Markets, you cannot buy it on Oren. Oren does not create tokens. It only lists tokens that issuers already offer on Solana. See the <Link href="/blog/pre-ipo-tokenized-stocks-solana">pre-IPO tokens guide</Link> for the company list and how to read the terms.</p>

      <h2 id="questions">Questions</h2>
      {faq.map((item) => (
        <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>
      ))}

      <p>A note on risk. Tokenized stocks can lose value, and pre-IPO tokens can be harder to sell. Nothing here is investment advice. Who can buy or hold a given token depends on the issuer and where you live. Only buy what you can afford to lose.</p>
    </PostLayout>
  );
}
