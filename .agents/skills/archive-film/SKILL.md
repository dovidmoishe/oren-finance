---
name: archive-film
description: Make a launch film, manifesto spot or story video from public-domain archive footage (no filming), with real archive voices, a generated score, and a motion-designed product or idea payoff. Use when someone wants a video "made from clips sourced online", archival/vintage/found-footage style, a Glider-style archive launch film, old newsreels or educational films recut to tell a new story, or a "before and after" film where history sets up a modern product. Covers story, sourcing and licences, shot finding, reel cutting, voices, score sync, motion payoff, QA and the post (caption, credits, founder quote).
---

# Archive film

Old footage tells the "before". Your product or idea is the "after". The film works when the archive itself makes the argument: real people, real voices, a line from 1957 that your product answers today.

For Oren films, read [references/oren.md](references/oren.md) first: truth rules, real app copy, palette, paintings and the post. For the payoff's motion, also follow [the Continuous Product Motion skill](../continuous-product-motion/SKILL.md). The "Mr. Finchley" film (December 2026) is the reference, and every rule below came from a note on it.

## The work loop

1. **Story first** ([references/story.md](references/story.md)). Pick one device and write a beat sheet before you touch footage. Find the *line*: an archive voice that your payoff can answer.
2. **Source** ([references/sourcing.md](references/sourcing.md)). Search public-domain collections, read each film's licence, download, and keep a `SOURCES.md` with titles, years, links and licences. Those notes become the credits.
3. **Find shots and lines.** Transcribe every candidate film with word timestamps (`hyperframes transcribe file --to srt`, or Whisper). Scan picture with `scripts/sheet.py`. Pick lines from the transcript first, then the shots around them.
4. **Cut the reel** with `scripts/reel.py shots.json`. It refuses (exit 2) when a shot straddles a cut inside the source. Fix every warning: a hidden cut reads as a flicker.
5. **Voices** with `scripts/voices.py cut|isolate|split`. Check every cut by transcribing it. Subtitle every archive voice.
6. **Score** ([references/sound.md](references/sound.md)). Generate or pick music, then **measure** it with `scripts/onsets.py`. Sync cuts and hits to measured onsets, never to the tempo you asked for.
7. **Build the payoff.** Use HyperFrames (see the `hyperframes` skill) or your motion tool: the archive plays in a window, then the window opens onto the product on the music's arrival.
8. **QA** ([references/qa.md](references/qa.md)). Run `scripts/scan.py render.mp4` for picture jumps and loudness, check that the mix is intelligible, then run a fresh-eyes reviewer. Repeat until it finds no P0.
9. **Ship the post** ([references/launch.md](references/launch.md)): caption, credits reply, founder quote. Then copy the file to the clipboard.

## Rules that came from real notes

- **No fake projector flicker, and no blink-length flash cuts.** Viewers read them as glitches, not style. Gate weave of 1 to 2 px is fine.
- **Never cut an insert into running motion design.** Not even a held 0.46 s archive shot. Carry the motion through: let the outgoing card ease back and blur out into the next beat.
- **Never leave a hole in the music.** Silence is allowed only as a story beat (the pivotal question), and the music has to come back on a measured musical point.
- **Land hits on the measured downbeat.** Being 0.19 s early felt wrong to the viewer even though nobody could say why. `onsets.py` prints the real arrivals.
- **The hit lands on content.** When the big moment hits, there are words on screen, not an empty row or a half-faded card.
- **Visuals and claims must agree.** A chart that says "below" can't sit next to a "met" check. Reveal the verdict when the evidence lands.
- **Give text time to be read.** On screen, it needs about (words ÷ 3) + 1 s. A static title card shouldn't sit much past that, especially in the first 8 seconds.
- **One unified treatment** for mixed sources: blend toward a single tone (`"tone": 0.6` in `shots.json`), plus light grain and a vignette.
- **Real UI and real copy only** in the payoff. No invented numbers, no returns or performance claims, no hype words, no em dashes.
- **Status copy must be true for a stranger.** If only the owner can use it today, say "Coming soon. Join the waitlist.", not "Available today".

## Scripts

All are Python 3 standard library plus ffmpeg. Run any of them with no arguments to see its usage.

```bash
S=.agents/skills/archive-film/scripts
```

| Script | Does |
|---|---|
| `scripts/ia.py search/meta/files/get` | Internet Archive search, licence check and download; writes `<file>.source.json` for credits |
| `scripts/sheet.py` | Contact sheets across a film or a window, to find shots |
| `scripts/cuts.py` | Lists a source's own cuts in a window |
| `scripts/reel.py shots.json` | Builds the reel from a JSON shot list, warns on hidden cuts, applies an optional unified tone |
| `scripts/voices.py` | Cuts voice lines with padding, isolates them with ElevenLabs in one pass, splits them at the quietest points |
| `scripts/onsets.py` | Real musical onsets, tempo and the biggest arrivals in a window |
| `scripts/scan.py` | Picture-jump events (flags flashes) and LUFS / true peak |

## Deliverables

- `renders/<name>-vN.mp4`: 1920×1080, 24 fps, H.264 + AAC, about -14 LUFS, true peak at or below -1 dBTP. Keep every version.
- `REVIEW.md`: newest version first, listing what changed and why, and what was not taken.
- `SOURCES.md`: every film used, with year, link and licence.
- Caption, credits reply and founder quote options, all checked against the post's character limit.
