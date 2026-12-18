---
name: oren-taste
description: Oren's taste rules for any interface, with the gate every UI change passes before it ships. Use before designing, building, restyling or reviewing a screen, section or component in apps/web, apps/mobile, apps/admin or apps/docs, including landing pages, app pages, cards, modals and copy on them. Brand colors, paintings and voice live in brand.md; this skill decides how much goes on a screen and how it reads.
---

# Oren taste

Oren already has its world: the painted valley, the mascot and the agent. Taste is the editing around it. Every screen makes one point, with one object and one action, in words a person who owns stocks would use.

Read [brand.md](../brand-graphics/brand.md) for colors, paintings, type and voice. This file adds budgets you can count, and a gate you run before shipping.

## The rules

Each rule has a budget. When a screen is over budget, cut or move something. Don't shrink everything to fit.

### One point per screen

A section is a headline, one sentence, one object and its action. The object is a painting with one product moment on it, a real UI piece, or one big number.

- Headline: two lines at most, at 1440 and at 390 wide. Use `text-balance`.
- One supporting sentence, about 22 words at most.
- One primary button and one text link per section. More actions go to the footer, a menu or a later section.
- No step lists or feature lists over five items. Don't repeat a list pattern twice on one page.

### Paintings carry the color

The interface is paper and ink. Color comes from the paintings.

- At most two full painted scenes per page: usually the hero and the closing band.
- Elsewhere, a painting may return blurred, as soft light behind a card or number. Never as wallpaper behind text.
- Lavender marks at most three small things per view: a link, a focus ring, a selected state.
- Green and red only mean a price moved.

### Big type, few weights

- Headlines are Onest, medium (500), with tight tracking: about `-0.05em` for a section and `-0.06em` for a page's hero. Don't bring in another headline face. Funnel Display was tried in December 2026 and Onest was kept.
- Words in the interface use Onest. Prices, amounts and percentages use Geist (`font-money`) with tabular figures.
- Weights 400 and 500 for words; 600 only for the wordmark and small labels that need it.
- The second line of a headline is muted (`text-paper-600` or `text-valley-muted`).
- Nothing smaller than 13px. Secondary text is paper-600 or darker.

### A real number as the hero

When a section is about a limit, a price or a count, let one number be the picture, set large in Geist.

- Only live values or rule limits: "$25 a trade", a live price, "1 hour", a real count of trades.
- Never returns, projections or invented prices. No "+76% with Oren".

### Say it in the user's words

- Speak in dollars and company names. When you mean everything Oren can trade (stocks, ETFs, pre-IPO), say "asset". When you mean one, name it: "NVIDIA".
- Keep these off a first screen: token symbols (NVDAx, xStock), route, catalog, mint, slippage, liquidity, USDC, grant. They belong one tap deeper, under About or Details.
- Name the action on buttons: "Buy NVDA", "Launch Oren", not "Submit" or "Continue".
- Sentence case everywhere. No eyebrows or pills above headings (see `AGENTS.md`).

### Say each fact once

- One price and one change figure per view. A change says its period in words ("today", "past week").
- If two components show the same value, delete one, don't restyle both.

### Quiet, precise surfaces

- Use the existing `<Button>` from `components/ui/button.tsx` as it is: black primary, one per view.
- Surfaces nest two deep at most: a page, then a card. No card in a card in a card.
- No icon-in-a-circle stat tiles. A stat is a number and a label.
- Shadows come from the shared ladder (`--elev-ring`, `--elev-soft`, `--elev-lift`).
- Floating chrome (the scrolled nav, sheets, toasts) is at least 94% opaque, so nothing reads through it.

### One thing moves

- At most one animated element per viewport: the ridge draws, or the agent types, or a number counts.
- Nothing loops faster than every four seconds. Everything respects `prefers-reduced-motion`.

## References are inspiration, not a look

When someone shares another product as a reference, take its editing and quality bar, never its type, colors, layouts or illustrations. Before building, write down which Oren element replaces each borrowed pattern: a painting for their gradient field, the mascot for their illustration, Geist for their big number.

## The taste gate

Run this at 1440×900 and 390×844 before a UI change ships. Paste it into the pull request with each box ticked, or a line saying why it can't be.

```md
### Taste gate
- [ ] Squint at 1440 and 390: one thing wins.
- [ ] Every headline fits on two lines at both widths.
- [ ] One primary button and one text link per section.
- [ ] Every figure appears once per view, with its period in words.
- [ ] No token symbols, route, catalog, slippage, liquidity or USDC on a first screen.
- [ ] Numbers are live values or rule limits; no returns or projections.
- [ ] No icon-in-a-circle tiles; surfaces nest two deep at most.
- [ ] Text is 13px or larger; secondary text is paper-600 or darker.
- [ ] Lavender marks three things at most; green and red only mean a price moved.
- [ ] One thing moves, and it stops under reduced motion.
- [ ] Floating chrome hides what's behind it.
- [ ] Sentence case, no eyebrows, no pills above headings.
```

Attach before and after screenshots at both widths for any visible change.

## Where the tokens live

- Fonts and tracking: `apps/web/app/globals.css` (`--font-sans`, `--font-display`, `--font-money`).
- Colors, ramps and shadows: `apps/web/app/styles/theme.css`.
- Buttons: `apps/web/components/ui/button-surface.ts`, shared with mobile.
- The public brand kit: `apps/web/app/brand/`. When a rule or value changes here, change it there and in brand.md too.
