# Storyboard: "Receipts to Golden Hour" (for approval)

- **Format:** 28.0 s at 1080×1920 and 60 fps (vertical master), plus a recomposed 16:9 cut.
- **Score:** "Golden Hour" (`assets/audio/golden-hour.mp3`, 120 BPM, so 1 bar = 2.0 s).
- **Music sync:** film t = 0 is file **8.104 s** (bar 5, beat 1). That puts the track's drop (file 16.104 s) on film **8.00 s**, and every scene change falls on a bar line at an even second. These timings come from `track.ts` and are **not yet checked by ear**.
- **Example numbers:** any number shown carries a small "Example" tag (see `research/verified-facts.md`). The no-numbers variant is at the end.

---

### S1 · 0.00–2.00 · Hook: the receipts
- **On screen:** "Your wallet kept the receipts." (lands at 0.60 s, two lines: "Your wallet" ink-white, "kept the receipts." in paper-400)
- **Composition:** full-frame near-black `#07060b`. A dense column of trade rows races upward: ticker disc (NVIDIA, Apple, Tesla, Microsoft, SOL), "Buy" or "Sell", a date. Signatures are abstract blurred glyph bars, with **no amounts and no readable hashes**.
- **Assets:** `icons/stock-*.png`, `icons/sol.png`, Inter.
- **Camera:** static, with the rows moving at about 2,400 px/s. At 0.45 s they decelerate hard (expo.out) and freeze. The line types into the gap.
- **Transition out:** the frozen rows lose saturation and slide toward the centre.
- **Type:** Inter 600, 112 px, −0.05em, left-aligned at the lower third.
- **Sound:** music in from bar 5 (the build). A soft high-speed paper/ticker texture under the scroll, stopping dead with a dry click on the freeze at 0.45 s. One soft key tick per word.
- **Emotion:** "wait, that's mine." Recognition, a little unease.
- **Hands off to:** the rows collapsing toward one point.

### S2 · 2.00–4.00 · Oren reads them back
- **On screen:** "Oren reads them back." (2.60 s) and a small line at 3.30 s: "From January 1. Nothing signed or sent."
- **Composition:** the rows fold into one horizontal line of light, which closes into a dot. The dot becomes the mascot's eyes, then the full mascot fades in at 120 px and looks toward the text.
- **Assets:** `logos/oren-mark.svg` (eye motion per `oren-logo.reference.tsx`).
- **Camera:** a slow push from 1.00 to 1.06.
- **Transition out (3.6–4.0):** the mascot's eyes glance up, and the frame brightens from the top as the intro painting's sky bleeds in (a vertical light wipe, not a crossfade).
- **Type:** Inter 600, 96 px. The small line is Inter 500, 32 px, at 60% white.
- **Sound:** a low airy swell into bar 7, and a tiny two-note blink on the eye glance.
- **Emotion:** trust, calm. It reads. It doesn't take.
- **Hands off to:** the sky above the intro painting.

### S3 · 4.00–8.00 · Wrapped arrives
- **On screen:** at 4.40 s, kicker "OREN WRAPPED" and headline "Your 2026 / in stocks." At 6.00 s (bar line) "stocks" swaps to "crypto." with the SOL disc, then back to "stocks." at 7.00 s.
- **Composition:** `scenes/intro.webp` fills the frame. Text sits in the mist zone, bottom-left. The share-image footer rule appears: mascot at left, "OREN.FINANCE/WRAPPED" at right (as in the product).
- **Camera:** the world translates down from the sky over 1.0 s (expo.out), arriving at 1.03, then settles. A slow push follows.
- **Animation:** words rise 18 px with blur → sharp and a 60 ms stagger. The swap is a vertical blur-roll on that word only.
- **Transition out (7.5–8.0):** the camera starts its horizontal travel into the next painting, so the drop lands mid-arrival.
- **Sound:** the build peaks. A soft whoosh on each swap. Silence for the last 1/8 beat before the drop.
- **Emotion:** anticipation.
- **Hands off to:** a pan right into the trades painting, timed to the drop.

### S4 · 8.00–10.00 · Drop: the count
- **On screen:** kicker "TRADES", "This year you made", a huge "128" counting up from 0 over 0.7 s, and "trades." A small "Example" tag sits top-right in a lavender pill.
- **Assets:** `scenes/trades.webp`, Geist tabular for the number.
- **Camera:** the travel lands on the drop (1.0 s expo.out), then a 1.02 → 1.00 settle.
- **Type:** the number in Geist 600 at 300 px, in a reserved width.
- **Sound:** **the drop**. A short mechanical count texture under the number, ending on a clean tick at the final digit.
- **Emotion:** release, delight.
- **Hands off to:** the number slides off left as the camera continues.

### S5 · 10.00–12.00 · Your number one
- **On screen:** kicker "YOUR NUMBER ONE", the NVIDIA disc scaling 0.9 → 1.0, "NVIDIA", tag "Example".
- **Assets:** `scenes/top.webp`, `icons/stock-nvidia.png`.
- **Camera:** a bar-line travel with the same values.
- **Sound:** a soft low "thup" on the disc landing.
- **Emotion:** "yes, that was me."
- **Hands off to:** camera travel.

### S6 · 12.00–14.00 · Your month
- **On screen:** kicker "YOUR MONTH", headline "April." A row of 12 thin month ticks with April filling, tag "Example".
- **Assets:** `scenes/rhythm.webp`.
- **Animation:** the ticks draw in at 40 ms stagger, and April fills on beat 3.
- **Sound:** 12 very quiet hi ticks, one per month mark, and a slightly brighter one on April.
- **Hands off to:** the sky darkening as the camera travels.

### S7 · 14.00–16.00 · After hours
- **On screen:** kicker "AFTER HOURS", headline "The night was yours." (product copy).
- **Assets:** `scenes/night.webp`.
- **Camera:** travel plus a slight downward tilt, the only vertical move, to feel the evening.
- **Sound:** filter the music's top end for 1 bar (a dark, close sound), and a single soft chime at the line end.
- **Emotion:** a wink, intimacy.
- **Hands off to:** the music filter opening on 16.0.

### S8 · 16.00–20.00 · Strongest moment: trader type
- **On screen:** kicker "YOUR TRADER TYPE". The title swaps on every beat (0.5 s): Diamond Hands → Day Trader → High Conviction → The Collector → The Stacker → The Explorer → Certified Degen → **Swing Trader**. It locks at 19.00 s and holds 1 s. All eight are the product's real types.
- **Assets:** `scenes/persona.webp`, with `grain/grain-lilac.jpg` crossfading in under the type from 18.5 s.
- **Camera:** locked off while the type works, with a slow 1.00 → 1.05 push over 4 s. On the lock there's a single 0.96 → 1 scale punch.
- **Type:** Inter 700 at 180 px. Each swap is a vertical blur-roll of 0.18 s. The final title gets two-line framing as in the product's persona scene.
- **Sound:** one dry flap-tick per swap, rising slightly in pitch, and a warm bass-and-bell hit on the lock (on the downbeat).
- **Emotion:** play, then identity. This is the screenshot moment.
- **Hands off to:** the title shrinking into its slot on the card.

### S9 · 20.00–24.00 · The card, and the share
- **On screen (20.0–22.0):** the card assembles in the product's layout: "2026 Wrapped", "Stocks · No. 0042", NVIDIA disc, "You", "7xKX…9fQa", "TRADER TYPE / Swing Trader", "TRADES 128 · RANK Top 8% · NUMBER ONE NVDA". The "Example" tag stays on.
- **On screen (22.0–24.0):** the card tilts 6° and splits into three stacked outputs: a story image, a link-preview card and a video frame with a play glyph. The line "Every scene, ready to post." appears (adapted from the PR's landing copy, "Every moment, ready to post.").
- **Assets:** `grain/grain-card.jpg`, `screenshots/wrapped-card.jpg` (layout reference; rebuild at full resolution), Inter and Geist, the Lucide play icon.
- **Camera:** the card arrives from the persona slot (an object continuity cut). On the split it pulls back to 0.86.
- **Sound:** a soft card-snap per element (40–80 ms stagger, grouped), and three airy whooshes on the split.
- **Emotion:** "I want mine." The share impulse.
- **Hands off to:** the outputs flying up and out of frame, revealing the sunset.

### S10 · 24.00–28.00 · Close and lockup
- **On screen:** at 24.5 s, "You made the trades." (white) / "Oren tells the story." (muted, 60%). At 26.0 s it resolves to the mascot, then "OREN" (Onest semibold, 0.16em), then "oren.finance/wrapped".
- **Assets:** `scenes/finale.webp` (or `brand/roadmap-valley.webp` as an alternative), `logos/oren-mark.svg`.
- **Camera:** a slow descent from the sky to the terrace, settling by 25.5 s. Fully still from 26.5 s.
- **Animation:** the mascot fades in with its eyes looking at the URL, and the URL types in last. Nothing moves in the final 1.0 s.
- **Sound:** the music edits to the outro (see the sound plan). The final hit lands at 26.0 s, and the tail fades out by 27.8 s. A faint mascot blink at 26.6 s.
- **Emotion:** warm, settled, curious. "Go see yours."

---

## Final script and on-screen copy (no voiceover)
1. Your wallet kept the receipts.
2. Oren reads them back.
3. From January 1. Nothing signed or sent.
4. OREN WRAPPED / Your 2026 in stocks. (swap: crypto.)
5. TRADES / This year you made 128 trades. [Example]
6. YOUR NUMBER ONE / NVIDIA [Example]
7. YOUR MONTH / April. [Example]
8. AFTER HOURS / The night was yours.
9. YOUR TRADER TYPE / Diamond Hands · Day Trader · High Conviction · The Collector · The Stacker · The Explorer · Certified Degen · Swing Trader
10. Card: 2026 Wrapped · Stocks · No. 0042 · Swing Trader · 128 · Top 8% · NVDA [Example]
11. Every scene, ready to post.
12. You made the trades. / Oren tells the story.
13. OREN · oren.finance/wrapped

**Quotable line (for X):** "Your wallet kept the receipts."
It's specific and true: every trade is a public Solana transaction, and Wrapped only reads it back.
Alternatives: "You made the trades. Oren tells the story." / "Same trades. Now they say something about you."

**No-numbers variant:** replace S4 to S6 with words only: "Where it started" (first trade, ticker only), "Your number one" (disc only, no count) and "After hours". The card shows only the trader type and the collector number slot.

---

## Sound design plan
- **Music:** the product's own "Golden Hour". Reuse needs your approval. If you'd rather have a fresh cue, the brief would be: 120 BPM future-house, a 4-bar build into the drop at 8 s, the same golden warmth, and a clean button ending at 26 s.
- **Edit:** start the file at 8.104 s. At film 24.0 s (a bar line), cut to the outro section near file 46.1 s (bar 24) so the film ends on the song's real ending rather than a fade mid-loop. **This edit point must be checked by ear.** The code says the outro starts "from 0:47", which isn't exactly on the bar grid.
- **SFX palette:** short, dry and quiet. Freeze click, key ticks, a count ticker, a disc thup, month ticks, a night chime, persona flap-ticks with a lock hit, card snaps, share whooshes and a mascot blink. Each sits on its visual event with tails trimmed. Sources would be ElevenLabs SFX (a paid call, so it needs approval) or a licensed library or procedural sounds. None were generated.
- **Mix:** the music ducks about 3 dB under the S8 lock hit and the S10 final hit only. Targets are about −14 LUFS integrated for social and a true peak of −1 dBTP or lower, to be measured on export.

## For approval
1. The recommended concept, "Receipts to Golden Hour".
2. Example numbers with an "Example" tag, or the no-numbers variant.
3. Reusing "Golden Hour" as the score.
4. A vertical 28 s master plus a 16:9 cut.
5. Releasing the film only after PR 191 merges and oren.finance/wrapped is live.
