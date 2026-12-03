# Verified facts: Oren Wrapped film

Sources checked on 2026-12-03:

- PR [dovidmoishe/oren-finance#191](https://github.com/dovidmoishe/oren-finance/pull/191), head `6e6d9e49`. I read the code from git and did not check it out.
- Repo `README.md` and `.agents/skills/brand-graphics/brand.md` at that commit.
- The public landing page at https://oren.finance. Analytics cookies were rejected.

Status key: **V** = verified in code or on the live site. **C** = a claim the site makes that I could not verify. **X** = do not use.

## The product (Oren)

| # | Fact | Status | Source |
|---|------|--------|--------|
| 1 | Oren is a trading platform for tokenized stocks on Solana, with an AI agent. | V | README, landing FAQ |
| 2 | Users think in stocks (familiar companies and tickers). Oren handles token variants and routes. | V | README ("You think in stocks. Oren handles the onchain complexity.") |
| 3 | Flow: Discover → Research → Review → Sign → Track. | V | README |
| 4 | Trades route through Jupiter. Limit orders are supported. | V | README, landing |
| 5 | Agent grants have a per-trade limit and a 24-hour limit, and can be revoked anytime. | V | landing |
| 6 | You can connect Oren to Claude, Cursor, Codex or Grok. | V | landing nav and "Bring your own agent" |
| 7 | Sign in with email and Oren prepares a Solana wallet. | V | landing FAQ |
| 8 | "Powered by" strip: Solana, tokens.xyz, Jupiter, OpenAI, Alchemy, gloam.trade. | V (as shown on the site) | landing |
| 9 | "Join 200+ traders" | C | landing. Unverified, so don't use it in the film. |
| 10 | Vault transactions are disabled until the program is deployed. | V | README. Keep the Vault out of the film. |

## Oren Wrapped (PR 191)

| # | Fact | Status | Source |
|---|------|--------|--------|
| 11 | Wrapped plays back a wallet's year of on-chain trades as a story, in stocks or crypto. The owner picks which. | V | PR body, `api/types/wrapped.ts` (`WrappedKind`) |
| 12 | It reads the public transaction history of the connected wallet from January 1. "Nothing is signed or sent." | V | `app/app/wrapped/page.tsx` FAQ |
| 13 | The year follows the user's time zone. | V | PR body, `wrapped.service.ts` |
| 14 | Story scenes, in order: intro, first trade, trades, range, top (number one), month, clock (after hours or weekends), fees, volume (private), plays (private), rank, persona, card. | V | `app/lib/wrapped.ts` `SCENE_KEYS` |
| 15 | Scene copy in the product includes "Where it started", "This year you made", "Your number one", "Your month", "After hours", "The night was yours.", "Weekends were yours.", "Network fees", "Among Oren traders" and "Your trader type". | V | `wrapped-story.tsx` |
| 16 | The eight trader types: Diamond Hands, Day Trader, Swing Trader, High Conviction, Certified Degen (crypto only), The Collector, The Stacker, The Explorer. | V | `app/lib/wrapped.ts` `personaCopy`, `WrappedPersona` |
| 17 | Trader type comes from how someone traded, "never from outcomes". An LLM may phrase the title and line; the type itself is rule-based. | V | `api/types/wrapped.ts`, PR body |
| 18 | Rank is "top X%" by trades among Wrapped cards of the same kind. It only appears once there are at least 20 cards. | V | `wrapped.service.ts` (`MIN_RANKED_CARDS = 20`) |
| 19 | Each card has a collector number ("No. 0042" style), counted in the order cards were made. | V | `Wrapped.number`, example card |
| 20 | Each scene can be shared as an image (1080×1920). There's also a summary card, a public share page with a link preview, and an MP4 video. | V | PR body, scene, image, og and video routes |
| 21 | Dollar figures are owner-only unless shared. The public card shows counts, never dollar amounts or returns. | V | `WrappedStats` doc comment |
| 22 | The profit and loss scene was **removed** in the last commit (`6e6d9e49`). Volume replaces it and stays private. | V | commit message |
| 23 | Soundtrack: "Golden Hour", made for Oren with ElevenLabs Music. 120 BPM, first beat at 0.104 s, a 16-second build, the drop on bar 9 (16.104 s), the outro from 0:47. Slides change on the bar line. | V (from code comments, not checked by ear) | `app/components/wrapped/track.ts` |
| 24 | Story art is golden-hour paintings (`app/public/wrapped/scenes`). Share images use dark, grainy colour fields (`grain/*`). | V | the files themselves |
| 25 | PR 191 is **open and not merged** (CI green as of 13:25 UTC). | V | GitHub |

## Numbers in the film

The PR's marketing gallery uses example values: 128 trades, NVIDIA as number one, April as busiest month, 1.84 SOL in fees, Top 8%, Swing Trader, card No. 0042, wallet 7xKX…9fQa. **These are illustrative, not real user data.** The film may use them only on a card visibly labelled "Example". The alternative is to use no numbers at all. This is your call to approve.

## Do not use (X)

- Profit, loss, return %, "best call" or plays figures. They were removed from the story, and the brand guide bans performance claims. Note that the landing page metadata and FAQ in PR 191 still say "your best call" and "How is profit worked out?". That copy is now stale, and it would be a good fix in the PR.
- "Real-time", "instant", "best price", or safety-of-funds claims.
- User counts ("200+ traders") or any metric not listed above.
- The Vault, autonomous trading (waitlist only) and partner endorsements.
