# Creative concepts and visual direction

## Three directions

### A. "The Receipts"
**Idea:** every trade you made is already a public receipt on Solana. Wrapped reads them back and turns a ledger into a story.
**Look:** it opens on a dark, dense, scrolling column of trade rows: ticker discs, Buy/Sell and a date. Signatures are blurred into abstract glyph bars so no fake records are shown. The column freezes, collapses into a single number, and the story plays on dark grain fields.
**Strength:** the most specific and truthful hook, and the most "on-chain".
**Risk:** dark and data-heavy all the way through. It loses Oren's painted warmth and could feel like any crypto tool.

### B. "One Long Golden Hour"
**Idea:** the year is one golden-hour day. The camera travels continuously through the Wrapped paintings, which are placed side by side as one panorama: intro dawn → top → rhythm → night → persona → finale sunset. Each painting holds one fact.
**Look:** pure brand world, with Oren's continuous-camera style (from the Drip benchmark) and soft mist zones for text.
**Strength:** beautiful, unmistakably Oren, and it uses owned art and the Wrapped track named "Golden Hour".
**Risk:** gentle. The first two seconds are a landscape, which is a weak hook, and the data moments can feel decorative.

### C. "What Kind of Trader Are You?"
**Idea:** the persona system leads. The film is a question answered by the eight real trader types, flashing past on the beat before one locks in.
**Look:** big kinetic Inter type on grain fields, with titles swapping per beat.
**Strength:** the most quotable and shareable, and it invites the viewer to find out.
**Risk:** thin on what Wrapped is. Without a frame it reads like a quiz app.

### Recommendation: B carried by A's hook and C's peak (**"Receipts to Golden Hour"**)
1. **Hook** (A): the ledger of trade rows, frozen by the line "Your wallet kept the receipts."
2. **Story** (B): the rows dissolve into light, and one continuous camera carries us through the golden-hour paintings, landing a Wrapped fact on each bar.
3. **Peak** (C): the trader-type slot runs through all eight real titles on the beat and locks.
4. **Close:** the numbered card, the share, the sunset finale and the Oren lockup.

The film moves from dark into colour, which is the emotional arc: raw transactions become a year that looks like something. It matches the product (paintings in the story, dark grain on the share cards) and ends in the brand's own world.

## Visual direction (recommended concept)

**Format.** Master is 1080×1920 at 60 fps, vertical, for X, Instagram and TikTok stories, since Wrapped's whole output is 9:16. A 1920×1080 cut is recomposed from `scenes/wide/*`, not cropped. Duration is 28.0 s, which is 14 bars of the 120 BPM track.

**Colour.**
- Hook: near-black `#07060b` (the story stage colour in `wrapped-story.tsx`) with paper-400 rows.
- Story: the paintings carry the colour. Kickers use the product's colours: Sun `#fdd793`, Bloom `#f4bfae`, teal `#9fe7de`, lilac `#c7bde7`.
- Card and close: grain-card, then the finale painting. The only accent is lavender `#6e5ba1` / `#b5a8dc`.
- No sky blue, no neon, no added glow and no particles. Green and red appear only if a price moves, which never happens in this film.

**Type.**
- Story text in **Inter** 600–700, matching the product's scenes and share images. Kickers are 13–15 px equivalent, uppercase, 0.18em tracking. Headlines are 120–220 px with −0.05em tracking.
- Lockup in **Onest** semibold "OREN" at 0.16em, numbers in **Geist** tabular.
- No em dashes. No hype words.

**Camera.**
- One world transform. The paintings sit edge to edge on a horizontal panorama (vertical 1080-wide plates with 0.6 s mist cross-blends at the seams).
- Bar-line moves: 1.0 s expo.out travel arriving at 1.03 scale, then a 0.5 s settle to 1.0. Inside each hold there's a slow push of about 0.0006 per frame, the same feel as the product's own ffmpeg zoompan.

**Text motion.**
- Kickers fade up 18 px.
- Headlines reveal word by word with a 60 ms stagger, going 0.96 → 1 scale and 7 → 0 px blur over 0.55 s (power4.out).
- Numbers count up in Geist tabular figures in reserved width, so nothing reflows.

**What to avoid.** Spotify's tap-bars aesthetic copied wholesale, 3D gimmicks, glow bloom, confetti, made-up dashboards and fake UI.

## Animation references
- **Oren Drip v4** (`assets/references/drip-v4-contact-sheet.jpg`): camera feel, reveal values and the end-card restraint.
- **Oren Wrapped share images** (`assets/screenshots/`): the exact scene layout (top caption, kicker plus headline at the bottom, footer rule with mascot and OREN.FINANCE/WRAPPED).
- **The product's own MP4 encoder** (`app/lib/wrapped-video.ts`): 2-bar holds on the first and last frames, 1 bar for the middle, and a cut onto the drop.
- **Kinetic type:** Apple keynote stat reveals (one huge number, a quiet label) and departure-board flaps for the persona slot, rendered as clean blur swaps rather than skeuomorphic flaps.
