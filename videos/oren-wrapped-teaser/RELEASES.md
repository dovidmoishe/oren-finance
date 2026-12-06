# Oren Wrapped teaser: versions

v2, v3 and v4 share the same picture, which is what `render/` builds. They differ only in their audio. The MP4s aren't in Git; v3 is the one registered for upload, as `oren-wrapped-teaser-v3.mp4` in `infra/videos.sha256`.

## Timeline (120 BPM; the drop lands on 8.0 s)

| Time | Shot |
|---|---|
| 0–2 s | "Your wallet kept the receipts." over the trade ledger |
| 2–6.5 s | "Your 3am trades." · "Your first trade." · "Your number one." |
| 6.5–8 s | Trader types on the beat: Diamond Hands, Certified Degen, The Collector, Day Trader |
| 8–10 s | Full-bleed "2026, wrapped." on the pine-cliff painting |
| 10–13 s | "Your year in stocks.": a fan of 5 stock cards, one lifting on each beat |
| 13–16 s | "Your year in crypto.": a fan of 5 crypto cards |
| 16–22 s | "Your year in trading, wrapped." with both summary cards; "Stocks and crypto · oren.finance/wrapped" |

Share cards match `app/lib/wrapped-art.tsx` (PR 191). Their numbers are illustrative examples, not real users:

- **Stocks:** Volume $5,840 · Number one NVIDIA, 37 trades · Busiest month March, 22 trades · Diamond Hands · summary card (86 trades, Top 12%, NVDA)
- **Crypto:** Network fees 2.37 SOL across 1,486 transactions · Volume $31,460 · 38% after midnight · Top 3% · Certified Degen · summary card (412 trades, Top 3%, SOL)

## v4 (local only, not published)
- **Music:** a third-party song (about 130 BPM) cut from 50.932 s, so its drop at 58.932 s lands on film 8.0 s and its near-silent break falls under the trader types and riser. Measured at −14.1 LUFS with a −1.8 dBFS peak.
- **Not committed:** the song's licence is unconfirmed, so neither the song nor the v4 MP4 is in the repo.
- **To rebuild with a licensed copy:** `MUSIC=/path/to/track.mp3 MUSIC_START=50.932 bash render/mix.sh`, then render as in the README.

## v3 (registered for upload)
- **Music:** an original instrumental generated with ElevenLabs Music for this film (`render/music-elevenlabs.mjs`, composition-plan mode, one request): `assets/audio/oren-wrapped-elevenlabs-v1.mp3`.
  - The build runs 0–8 s, the drop lands on 8.0 s, and a final hit comes about 16 s in. It fades to silence by about 19 s, so the end card plays mostly over the SFX.
- **Mix:** measured at −15.3 LUFS integrated with a −1.4 dBFS peak after the AAC encode.
- **Rebuild:** `MUSIC=assets/audio/oren-wrapped-elevenlabs-v1.mp3 MUSIC_START=0 bash render/mix.sh`.

## v2
- **Music:** "Golden Hour" (the Wrapped in-app track) from 8.104 s; this is the mix script's default.
- **Mix:** measured at −13.9 LUFS. v2 was mixed before the limiter was added, so a rebuild today comes out slightly quieter on peaks.

## v1
An 18-second cut with a phone ending and "Coming soon". It was replaced by v2; the current code doesn't rebuild it.

## Checks done and not done
- Done: duration, frame rate, resolution, codec, loudness and peaks were measured on each export, and the drop timing was measured from the audio energy.
- Not done: nobody has listened to any of the mixes.
