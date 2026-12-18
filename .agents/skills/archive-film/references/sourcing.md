# Sourcing footage you can use

## Where to look (free to use, but check each item)

| Source | Notes |
|---|---|
| **Internet Archive, Prelinger Archives** (`collection:prelinger`) | Best for 1930s–1970s educational, industrial and sponsored films. Most items carry a Public Domain mark (`licenseurl` creativecommons.org/licenses/publicdomain). Prelinger appreciates a credit. |
| Internet Archive `publicdomainmovies`, `feature_films`, `classic_tv` | Mixed. Read each item's licence and rights fields. |
| US National Archives (NARA, catalog.archives.gov) | US federal government works are generally public domain. Watch for third-party material inside them. |
| NASA (images.nasa.gov) | Generally public domain. Don't imply endorsement or use the logo. |
| Library of Congress (loc.gov/film-and-videos) | Many items say "no known restrictions". Read the rights statement. |
| Wikimedia Commons | Each file has its own licence. CC BY needs attribution, and CC BY-SA attribution plus share-alike. |

Avoid: British Pathé, AP, Reuters and Getty (licensed), YouTube rips of "old footage", and anything whose rights line says "all rights reserved". If a film was sponsored by a company that still exists, it may still be fine as public domain, but never imply that company endorses you.

## Commands

```bash
S=.agents/skills/archive-film/scripts
python3 $S/ia.py search "stock exchange" --collection prelinger --year 1930-1965
python3 $S/ia.py meta WorkingD1957          # licence + description: keep this as proof
python3 $S/ia.py files WorkingD1957
python3 $S/ia.py get WorkingD1957 sources/raw
```

`get` takes the largest MP4 that isn't the 512kb proxy, and writes `<file>.source.json` with title, year, licence and page. Turn those files into `SOURCES.md`.

Searching works best with plain nouns plus the collection filter: "stock exchange", "bank", "office", "telephone operator", "assembly line", "computer", "household budget". Sort by downloads, because the popular items are often the best transferred.

## Before a film goes in the cut

- [ ] The licence or rights line says public domain, or the licence allows your use.
- [ ] The year comes from the item page, not a guess. Labels on screen must match it.
- [ ] Transcribed with word timestamps (`hyperframes transcribe <file> --to srt -o tx/`, which also writes `.words.json`).
- [ ] Contact sheet made (`sheet.py sheet.png file.mp4 --every 10`).
- [ ] Any shot you pick has passed `cuts.py file.mp4 <in> <dur>` with no cuts inside it (`reel.py` checks this too).
