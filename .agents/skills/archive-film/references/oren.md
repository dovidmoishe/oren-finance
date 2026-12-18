# Oren layer

Use this on top of the general workflow whenever the film is for Oren. For the payoff's camera, UI motion and pacing, also follow [the Continuous Product Motion skill](../../continuous-product-motion/SKILL.md).

## Truth

- Oren's AI agents turn what a user wants into rules, trade them, and explain every action. Say only what is true for a stranger today. While autonomous trading is waitlist-only, the status line is "Coming soon. Join the waitlist." with the link `oren.finance/autonomous`. Never use "Paper trading today" or "Available now".
- No returns, performance, prices, balances or percentages. A sample count ("537 trades") is fine in a teaser. Money imagery doesn't belong in the payoff.
- An example agent card carries an "Example" label and the real "Paper money" pill.
- Naming: the chat is **Oren**, a running strategy is an **agent**, a strategy template is a **playbook**. Don't mention competitors.

## Real UI and copy

Take every string from `apps/web/i18n/messages/en.json`. Don't paraphrase it. The ones the Finchley film used:

| Key | Text |
|---|---|
| `agents.describe.title` | Describe a new agent |
| `strategies.author.agent` | Written by the agent |
| `strategies.run.decidesDaily` | It checks once each trading day, during market hours. |
| `agents.now.why` / `agents.now.whySummary` | Why / "# checks behind this decision" |

The agent's explanation follows the pattern in root `AGENTS.md`: "Sold QQQ: it closed the month below its 200-day average; it buys back after a monthly close above it." The rules, the trade, the timestamp (market hours, like 9:31 AM), the Why checks and any chart must all agree with one another.

## Look

- Archive: 4:3 window at 1440×1080 on black, one unified tone, light grain and vignette, and gate weave of 1 to 2 px. No projector flicker.
- Payoff: mist ground `#fefbf5`, ink `#13100c`, body `#474139`, muted `#746c62`, line `#eae5df`, lavender `#6e5ba1` (accent only), agent note ground `#f7f5ff`, subtitle sun `#fdd793`. Black buttons. Onest for headlines, Geist for numbers and timestamps.
- Paintings, full bleed, from `apps/web/public`: the valley is `oren-editorial-landscape-hero.webp`, and the garden is `agents-coastal-garden-hero.webp`. The logo is `oren-mark.svg`.
- The window opens from 4:3 to 16:9 onto the valley on the music's arrival.
- No pill eyebrows above headlines, no em dashes, no hype words.

## Sound and keys

The ElevenLabs key is in the API's git-ignored `.env`. Pass that file through `ELEVENLABS_ENV_FILE`, and never print the key or commit it. The approved Finchley score was ElevenLabs music with a felt piano and pulse, edited by whole phrases. The user liked the effects (keys, press, whoosh, impact, chime).

## Post

- Tag `@orenfinance_`. Tag `@coingecko_api` as the market-data source ("Market data via @coingecko_api", or "backtested on @coingecko_api data").
- The credits reply goes under the main post (see `launch.md`).

## Where films live

Build each film in its own project folder outside this repository: renders, sources and notes are not repo files. Keep `REVIEW.md`, `SOURCES.md` and the renders there. Releases follow the separately deployed media workflow noted in root `AGENTS.md`.
