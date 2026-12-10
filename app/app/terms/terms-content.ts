// DRAFT pending legal review. Not reviewed by a lawyer. Do not treat as final.
// Every statement about how Oren works is taken from the code. Facts the repo does not
// hold are written as [PLACEHOLDERS] and render highlighted on the page.
import type { LegalSection } from "@/components/landing/legal-document";

export const TERMS_PATH = "/terms";
export const TERMS_UPDATED = "December 10, 2026";

export const TERMS_INTRO =
  "These terms are an agreement between you and [COMPANY LEGAL NAME] (\"Oren\", \"we\", \"us\"). Please read them before you use Oren. Our Privacy Policy explains how we handle your data.";

export const TERMS_SECTIONS: readonly LegalSection[] = [
  { id: "about", title: "About Oren and these terms", blocks: [
    "Oren is an AI terminal for tokenized stocks on Solana. You can research stocks with AI, follow your portfolio and review trades in your wallet. You can also connect an AI agent, for example Claude through MCP, that trades inside limits you set with a trading grant.",
    "Autonomous agent trading on rules is rolling out with a waitlist. It is not available to everyone, and some features may be limited to some accounts while we test them.",
    "These terms cover the website at oren.finance, the Oren app, our API and MCP server, and our command-line tools (together, \"Oren\"). By using Oren you agree to these terms. If you do not agree, do not use Oren.",
  ] },
  // TODO(legal): no geo-blocking, age gate or KYC exists in the code. Confirm the eligibility
  // rules below with counsel and with each token issuer's published restrictions.
  { id: "eligibility", title: "Who can use Oren", blocks: [
    "You must be at least [MINIMUM AGE] years old, and old enough to form a binding contract where you live.",
    "Tokenized stocks are issued by third parties, and each issuer decides who may hold them. As the issuers require, tokenized stocks are not offered to:",
    [
      "US persons, or anyone in the United States.",
      "People in countries or regions under sanctions, or in any jurisdiction where the issuer restricts them ([RESTRICTED JURISDICTIONS LIST]).",
      "People on a sanctions list, or acting for someone who is.",
    ],
    "You are responsible for checking that you are allowed to buy, hold and sell tokenized stocks where you live. Do not use Oren if the law, or an issuer's rules, do not allow you to.",
  ] },
  // TODO(legal): the code confirms Oren never holds wallet private keys, but a trading grant
  // lets Oren's servers sign within limits. Confirm whether "non-custodial" is the right label.
  { id: "accounts-wallets", title: "Accounts and wallets", blocks: [
    "You sign in with an email address or a Solana wallet. Sign-in and embedded wallets are provided by Privy. If you sign in with email and have no wallet, Oren creates a Privy embedded Solana wallet for you.",
    "Oren does not hold your wallet's private keys and will never ask for them. You control an external wallet yourself. An embedded wallet is secured by Privy, and you control it through your sign-in. Keep your sign-in, devices and wallet secure. We cannot recover funds sent to the wrong address or lost through a compromised account.",
    "Trades settle on Solana in your wallet. Most trades need your signature for that exact transaction before they are sent.",
    "If you approve a trading grant, you add a signer to your embedded wallet. That signer lets Oren's servers sign trades for you, but only within the grant's limits. You sign the grant's terms with your wallet first. A grant has:",
    [
      "A per-trade limit and a 24-hour spending limit, in dollars.",
      "A maximum slippage. A trade above it is refused.",
      "A list of allowed stocks. Selling stays off unless you turn it on.",
      "An expiry, or no expiry until you revoke it.",
    ],
    "You can revoke a grant at any time from Settings. Amounts already charged to a trade count against your limits, even if that trade fails or its result is uncertain. We may also pause signing at any time.",
    "A private balance (provided through Gloam) uses a key made from your wallet's signature. That key stays in your browser. Oren never holds it and cannot spend a private balance. Adding money and cashing out are public on Solana.",
  ] },
  { id: "tokenized-stocks", title: "Tokenized stocks", blocks: [
    "Tokenized stocks are tokens that track the price of a company's shares. They are issued by third parties, not by Oren. Oren does not issue, hold, back or redeem them.",
    "A tokenized stock is not the same as owning the share. It may not give you voting rights, dividends paid the same way, or other shareholder rights. Your rights depend on the issuer's terms, which you should read.",
    "Prices can differ from the underlying stock, liquidity can be thin, and trading can pause. An issuer can fail, change its terms, freeze tokens or stop redemptions. You can lose some or all of the money you put in.",
  ] },
  { id: "no-advice", title: "Not investment, legal or tax advice", blocks: [
    "Nothing on Oren is investment, financial, legal or tax advice, or a recommendation to buy or sell anything. Research, scores, briefs, backtests and paper trading are information only. Past results do not predict future returns.",
    "You make your own decisions and are responsible for them. Talk to a licensed professional if you need advice.",
  ] },
  { id: "ai-output", title: "AI output", blocks: [
    "Oren uses AI models to answer questions, summarize news and explain research. AI output may be wrong, incomplete or out of date. It can misread data or state things with more confidence than it should.",
    "Market and research data come from third-party providers and can be delayed, missing or wrong. Check anything important yourself before you act on it.",
  ] },
  { id: "agents", title: "Connected agents and trading grants", blocks: [
    "You can connect an AI agent to Oren through MCP and OAuth. Oren cannot verify the app on the other side of a connection. Only connect agents you trust.",
    "An agent acts on your instructions and the rules you set. It can misunderstand you, follow rules that turn out badly, or keep trading while markets move fast. With a trading grant it can place trades without asking you each time, up to your limits.",
    "You are responsible for the agents you connect, the grants you approve, the limits you choose, and every trade placed under them. Review your connections and grants often, and revoke them when you no longer need them. Revoking an app connection does not revoke a trading grant. Revoke both.",
    "Agent connections expire after seven days, and you can remove them sooner in Settings.",
  ] },
  { id: "fees", title: "Fees", blocks: [
    "Oren charges a platform fee of 0.5% of the trade amount, paid in USDC. The fee is shown in the trade review before you sign.",
    // TODO(legal): in the current code, trades an agent places under a trading grant carry no
    // platform fee. Confirm whether the terms should promise that or leave it to the review screen.
    "Oren covers the Solana network fee only on eligible trades you review and sign in the app. You pay network fees on everything else, for example transfers, withdrawals and trades placed by a connected agent.",
    "Swap routes, token issuers and other services may charge their own fees or spreads. We may change our fees. New fees apply only to trades made after the change.",
  ] },
  { id: "prohibited-use", title: "What you must not do", blocks: [
    "When you use Oren, you must not:",
    [
      "Break any law or sanctions rule, or help anyone else do so.",
      "Use Oren where you are not allowed to hold tokenized stocks.",
      "Manipulate markets, launder money or trade on inside information.",
      "Use someone else's account, wallet or grant without their permission.",
      "Probe, attack, overload or get around the limits or security of Oren.",
      "Scrape Oren or use it to build a competing product or train AI models.",
      "Misrepresent who you are, or send harmful, illegal or abusive content.",
    ],
  ] },
  { id: "third-parties", title: "Third-party services", blocks: [
    "Oren relies on other services. They include Privy for sign-in and embedded wallets, Jupiter and Titan for swap routes and limit orders, Gloam for private balances, AI model providers, third-party market and research data providers, and the Solana network itself.",
    "We do not control these services and are not responsible for them. Their own terms may apply to you. Transactions on Solana are public and cannot be reversed.",
  ] },
  { id: "intellectual-property", title: "Intellectual property", blocks: [
    "Oren's software, design, text, images, brand names and logos belong to Oren or its licensors. They are covered by the Oren Proprietary License. We give you a personal, limited, revocable right to use Oren as offered. You may not copy, modify, host or resell it.",
    "You keep any rights you have in what you send us. You let us use it to run and improve Oren. If you send feedback, we may use it without owing you anything.",
  ] },
  { id: "disclaimers", title: "Disclaimers", blocks: [
    "Oren is provided \"as is\" and \"as available\". To the extent the law allows, we make no promises that Oren will be accurate, uninterrupted, secure or free of errors, or fit for any purpose. Features may change or stop.",
  ] },
  { id: "liability", title: "Limitation of liability", blocks: [
    "To the extent the law allows, Oren is not liable for indirect or consequential losses, lost profits, lost data, or losses from market moves, token issuers, third-party services, blockchain failures, connected agents, or trades placed under a grant you approved.",
    "To the extent the law allows, our total liability to you is limited to the greater of the fees you paid Oren in the 12 months before the claim and [LIABILITY CAP AMOUNT]. Some laws do not allow these limits, so they may not all apply to you.",
  ] },
  { id: "indemnity", title: "Indemnity", blocks: [
    "You agree to cover Oren's losses and reasonable costs from claims that arise because you broke these terms or the law, or from agents and grants you set up.",
  ] },
  { id: "termination", title: "Suspension and termination", blocks: [
    "You can stop using Oren at any time. We may suspend or end your access, or revoke grants and connections, if you break these terms, if the law requires it, or to protect users or Oren.",
    "Ending access does not affect tokens in your wallet. Sections that by their nature should continue, such as fees owed, disclaimers, liability and disputes, continue after termination.",
  ] },
  { id: "changes", title: "Changes to these terms", blocks: [
    "We may update these terms. We will change the date at the top, and for significant changes we will give notice in the app or by email where we can. If you keep using Oren after a change, you accept the new terms.",
  ] },
  { id: "law-disputes", title: "Governing law and disputes", blocks: [
    "These terms are governed by the laws of [GOVERNING LAW JURISDICTION].",
    "Before starting a formal dispute, contact us at [CONTACT EMAIL] so we can try to resolve it. If we cannot, disputes will be resolved in [DISPUTE RESOLUTION VENUE].",
  ] },
  { id: "contact", title: "Contact", blocks: [
    "[COMPANY LEGAL NAME], [COMPANY ADDRESS].",
    "Email: [CONTACT EMAIL].",
  ] },
];
