# Oren Wrapped teaser

A 22-second, 1920×1080, 60 fps launch film for Oren Wrapped (PR 191): "Your year in trading, wrapped." It covers both stocks and crypto. Everything needed to rebuild it is in this folder: the renderer, the share-card generator, the music and SFX, plus the research and storyboard behind it.

The published export (`oren-wrapped-teaser-v3.mp4` + poster) is **not** in Git. Like every Oren film, it goes through `infra/videos.sha256` and the upload flow in `infra/VIDEO_ASSETS.md`. Running the steps below rebuilds it.

## How it works

Each frame is a pure function of time. `render/index.html` + `render/film.js` lay out the film in DOM/CSS, and `window.renderFrame(t)` positions everything for time `t`. There are no clocks, physics or prior-frame state. `render/render.mjs` starts a loopback server, drives a headless Chromium browser through Playwright, screenshots every frame and pipes the frames into ffmpeg (H.264, yuv420p, BT.709). Running it twice gives the same frames.

| Path | What it is |
|---|---|
| `render/film.js` | The timeline: shots, captions, card fans, end card. 120 BPM grid; the drop and full-bleed "2026, wrapped." land on 8.0 s. |
| `render/index.html` | Stage, styles and layers (dotted frame, rounded window, captions, fans, end cards). |
| `render/render.mjs` | Frame renderer: `--stills t1,t2` for checks, or a full video. |
| `render/cards.html` + `cards.mjs` | Share cards drawn to match `app/lib/wrapped-art.tsx` (PR 191), output to `cards/` as 1080×1920 PNGs plus transparent summary-card art. The numbers are illustrative. |
| `render/sfx.sh` | Synthesizes the five UI sounds (tick, click, rise, swish, bell) with ffmpeg alone. No samples. |
| `render/mix.sh` | Music + SFX on the film's cue times, two-pass loudnorm to −14 LUFS, then a −3 dBFS limiter. |
| `render/music-elevenlabs.mjs` | Optional: generates a new score with the ElevenLabs Music API (offline plan by default; a paid call needs `--generate --allow-paid-request` and your own `ELEVENLABS_API_KEY`). |
| `assets/` | Wrapped paintings (`scenes/`, `scenes/wide/`), grain backgrounds, logo, ticker icons, screenshots of the Wrapped UI, and audio. All first-party, from PR 191 and the Oren app. `research/asset-manifest.md` lists the source of each file. |
| `assets/audio/` | `golden-hour.mp3` (the Wrapped in-app track) and `oren-wrapped-elevenlabs-v1.mp3` (the v3 score, generated for this film; its request and sha256 are in the `.json` next to it). |
| `research/`, `storyboard/` | Product analysis, verified facts, asset manifest, concepts, visual direction and the original storyboard. |
| `RELEASES.md` | Notes on each version (v1–v4) and how they differ. |

There's no Python in this project. It's Node, a Chromium browser and ffmpeg (bundled through `ffmpeg-static`).

## Rebuild

You need Node 20 or newer and any Chromium-based browser. The default browser path is Brave on macOS; set `CHROME_PATH` to use another, e.g. Chrome.

```bash
cd videos/oren-wrapped-teaser
npm ci --prefix render                      # playwright-core, ffmpeg-static, Inter + Onest fonts
node render/cards.mjs                       # -> cards/*.png
MUSIC=assets/audio/oren-wrapped-elevenlabs-v1.mp3 MUSIC_START=0 bash render/mix.sh   # -> cache/mix.wav
node render/render.mjs --stills 0.8,8.4,11,17.5                                     # quick look -> cache/stills/
node render/render.mjs --fps 60 --name oren-wrapped-teaser-v3 --audio cache/mix.wav --out exports
```

- A 60 fps render takes a few minutes. For a fast preview use `--fps 15 --scale 0.5`.
- `render.mjs` refuses to overwrite an existing output, so give each revision a new `--name`.
- To publish a new revision, follow `infra/VIDEO_ASSETS.md`: new filename, update `infra/videos.sha256`, upload and verify before deploying.

### Using a different track

`bash render/mix.sh` with no variables uses Golden Hour, cut so its drop lands on 8.0 s. For any other track, set `MUSIC` and set `MUSIC_START` to the track's drop time minus 8 s. The film's cuts follow a 120 BPM grid, so tracks at other tempos line up only at the drop. v4 used a third-party song cut from 50.932 s; that song isn't committed because its licence hasn't been confirmed (see `RELEASES.md`).

## Before posting

- The share-card numbers ($5,840, $31,460, 2.37 SOL, Top 3% and so on) are illustrative examples, not real users.
- ElevenLabs-generated music is subject to the generating account's plan terms; check commercial use before paid promotion.
- The end card says "oren.finance/wrapped"; post the film only once that page is live.
