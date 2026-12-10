// DRAFT pending legal review. Not reviewed by a lawyer. Do not treat as final.
// Every statement about data handling is taken from the code (see LEGAL_DRAFT_NOTES.md in
// the review branch). Facts the repo does not hold are [PLACEHOLDERS], rendered highlighted.
import type { LegalSection } from "@/components/landing/legal-document";

export const PRIVACY_PATH = "/privacy";
export const PRIVACY_UPDATED = "December 10, 2026";

export const PRIVACY_INTRO =
  "This policy explains what data Oren collects, why, who we share it with and the choices you have. It applies to oren.finance, the Oren app, our API and MCP server, and our command-line tools.";

export const PRIVACY_SECTIONS: readonly LegalSection[] = [
  { id: "who-we-are", title: "Who we are", blocks: [
    "Oren is run by [COMPANY LEGAL NAME], [COMPANY ADDRESS]. We are the controller of the personal data described here.",
    "For privacy questions or requests, email [PRIVACY CONTACT EMAIL]. [DATA PROTECTION OFFICER CONTACT, IF REQUIRED]",
  ] },
  { id: "data-we-collect", title: "Data we collect", blocks: [
    "Account. Sign-in is provided by Privy. We receive your Privy user ID, the email address and wallets linked to your account, and if you have linked an X account, its name, username and picture (used only for Wrapped).",
    "Wallet and on-chain data. Your wallet address, balances, positions and transaction history. Much of this is public on Solana. We also keep portfolio snapshots so we can show your history.",
    "Trading and grants. Trades you prepare, review and sign, including amounts, prices, routes, fees and transaction signatures. Limit orders. Trading grants and their limits, expiry, revocation and the signed approval. Agent connections, the permissions you gave them, and an audit log of what they did.",
    "Chat and AI prompts. Your messages to the Oren agent, its replies, the tools it used, and the model you chose. Saved research and notes.",
    "Private balance. The link between your wallet and its private balance address, which is public on Solana. We never receive the private balance key.",
    "Waitlist. Your email, where on the site you signed up, your consent, and whether you confirmed or unsubscribed.",
    "Preferences and notifications. Time zone, language, email alert choices, and price alerts and reminders you set.",
    "Feedback. What you send us through the feedback form, with your user ID, wallet, email and the page you were on.",
    "Usage analytics, only with your consent. Pages you visit, a random visitor ID and session ID, the site that referred you, campaign tags in the link, your browser's user agent, and page performance timings. See Cookies and analytics below.",
    "Device and log data. Our servers log each request, including your IP address, user agent, the page requested and the referring page. We do this for every visitor, for security and to keep Oren running.",
    "Paper trading and strategies. Simulated trades, test runs and the rules you set. No real money moves in paper trading.",
  ] },
  { id: "how-we-use-it", title: "How we use your data", blocks: [
    [
      "To run Oren: sign you in, show your portfolio, prepare and route trades, and enforce the limits of your trading grants.",
      "To answer your questions with AI, using your messages and your portfolio as context.",
      "To send emails you asked for: waitlist confirmation and invites, morning briefs, price alerts, reminders and trade receipts.",
      "To keep Oren secure: rate limits, abuse prevention, audit logs and investigating problems.",
      "To understand how Oren is used and keep it fast, only if you allow analytics.",
      "To reply to feedback and support requests, and to meet legal duties.",
    ],
    // TODO(legal): confirm the lawful basis for each purpose (contract, consent, legitimate
    // interests, legal obligation) for GDPR and the Nigeria Data Protection Act 2023.
    "We rely on these legal bases: to perform our contract with you, your consent (analytics and marketing email), our legitimate interests (security and improving Oren), and legal obligations. We do not sell your personal data.",
  ] },
  { id: "sharing", title: "Who we share it with", blocks: [
    "We share data only with service providers who help us run Oren, and only what they need:",
    [
      "Privy, for sign-in and embedded wallets.",
      "AI model providers that receive your chat messages and the context we add, such as your wallet address, portfolio and earlier messages. By default this is OpenAI. If you choose a Claude model, your messages go to Anthropic through Cencori, an AI gateway that keeps its own request logs for a limited time. We also send an account identifier so these providers can detect abuse.",
      "Jupiter and Titan, which receive trade details to quote and route swaps and limit orders.",
      "Gloam, which runs private balances. We report confirmed deposits to Gloam.",
      "Third-party market and research data providers, which receive stock tickers and wallet addresses to return data. They do not receive your chat messages.",
      "An email delivery provider, which receives your email address and the message.",
      "Hosting and infrastructure providers that store and serve our systems.",
    ],
    "Blockchains are public. Your wallet address, trades, transfers, and private balance deposits and cash-outs can be seen by anyone on Solana, forever. We cannot remove them.",
    "Some things are public only if you choose: a public trader profile shows your wallet, positions and history on the leaderboard, and a shared Wrapped card shows your stats (and amounts only if you turn that on). Anyone can create a Wrapped summary from a public Solana address.",
    "We may also share data when the law requires it, to protect people or Oren, or as part of a merger or sale of the business.",
  ] },
  { id: "cookies", title: "Cookies and analytics", blocks: [
    "We use essential cookies and browser storage to keep you signed in and remember settings such as language, theme and your selected wallet. These are always on, because Oren does not work without them. Privy sets its own sign-in cookies.",
    "Analytics are off until you choose. The cookie banner offers \"Reject analytics\" and \"Accept analytics\" with equal weight. If your browser sends Global Privacy Control or Do Not Track, we treat that as a refusal and do not show the banner.",
    "If you accept, we store a random visitor ID in your browser and record pages you visit and page performance. We do not use third-party analytics or advertising trackers. If you reject, we delete the analytics ID.",
    "We keep your choice in a cookie for about six months, then ask again. You can change it at any time with Cookie settings in the footer or in Settings.",
    // TODO(legal): the server logs below are kept for every visitor regardless of the banner,
    // and an operator tool can turn them into hashed daily visit counts. Confirm this is covered.
    "Separately from the banner, our server logs record every request for security and operations. We may count visits from these logs, using hashed values instead of raw IP addresses.",
  ] },
  { id: "retention", title: "How long we keep it", blocks: [
    [
      "Server access logs: up to 90 days.",
      "Detailed analytics page views: 30 days. After that we keep daily totals, and hashed visitor and session IDs. We do not keep raw IP addresses in analytics.",
      "Hashed IP addresses used to rate-limit Wrapped lookups: 24 hours.",
      "Agent connections: 7 days unless renewed or removed earlier.",
      "Database backups: 14 days on our server. [OFF-SITE BACKUP RETENTION PERIOD] for off-site copies.",
      "Consent cookie: about six months. Language cookie: one year.",
      "Account, trading, grant, chat, feedback and waitlist records: [RETENTION PERIOD]. Trading records may need to be kept longer to meet legal duties.",
    ],
    "You can delete price alerts, reminders, saved research and Wrapped cards yourself. Unsubscribing from the waitlist or an email stops those emails. For anything else, email [PRIVACY CONTACT EMAIL].",
  ] },
  { id: "security", title: "Security", blocks: [
    "We protect data with access controls, encryption in transit, and hashing for analytics identifiers. Trading grants need two separate keys to sign, and their limits are checked on our servers before every trade. Private balance keys never leave your browser.",
    "No system is perfectly secure. If a breach affects your data, we will tell you and the regulator where the law requires.",
  ] },
  { id: "your-rights", title: "Your rights", blocks: [
    "Depending on where you live, including under the GDPR and the Nigeria Data Protection Act, you may have the right to:",
    [
      "Access the personal data we hold about you.",
      "Correct data that is wrong.",
      "Delete your data, where we do not need to keep it.",
      "Object to, or ask us to restrict, how we use it.",
      "Receive your data in a portable format.",
      "Withdraw consent at any time, for example for analytics or emails. This does not affect what we did before.",
      "Complain to a supervisory authority, such as the Nigeria Data Protection Commission or the data protection authority where you live.",
    ],
    // TODO(legal): there is no self-serve account deletion or data export in the product yet.
    "To use these rights, email [PRIVACY CONTACT EMAIL]. We may need to confirm the request comes from you, for example by asking you to sign in or sign a message with your wallet. We will reply within [RESPONSE PERIOD]. We cannot delete data on Solana.",
  ] },
  { id: "transfers", title: "International transfers", blocks: [
    "Our service providers may process data in other countries, including the United States. Our servers are hosted in [HOSTING LOCATION]. Where the law requires, we use safeguards such as standard contractual clauses for these transfers.",
  ] },
  { id: "children", title: "Children", blocks: [
    "Oren is not for anyone under [MINIMUM AGE]. We do not knowingly collect data from children. If you think a child has given us data, contact us and we will delete it.",
  ] },
  { id: "changes", title: "Changes to this policy", blocks: [
    "We may update this policy. We will change the date at the top, and for significant changes we will give notice in the app or by email where we can.",
  ] },
  { id: "contact", title: "Contact", blocks: [
    "[COMPANY LEGAL NAME], [COMPANY ADDRESS].",
    "Privacy requests: [PRIVACY CONTACT EMAIL]. Other questions: [CONTACT EMAIL].",
  ] },
];
