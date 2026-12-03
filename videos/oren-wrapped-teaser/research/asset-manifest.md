# Asset manifest

> In the repo copy (`videos/oren-wrapped-teaser/`), files the film does not use and that already exist on master (brand landscapes, product UI, integration logos, the app icon) were left out to avoid duplicates. Their repo paths are still listed below.

Every file under `assets/` is a byte-for-byte copy taken with `git show` from `dovidmoishe/oren-finance` at PR 191 head `6e6d9e49`. Nothing was redrawn, resized or recompressed. Originals stay in the repo. All of it is Oren-owned first-party material unless noted.

Ready means production-ready as-is. Ref means reference only, not for the frame.

## Logos (`assets/logos/`)
| File | Original location | Format / size | Use in film | Ready |
|---|---|---|---|---|
| oren-mark.svg | app/public/oren-mark.svg | SVG vector | Mascot in hook transition and the final lockup. The source of truth. | Ready |
| oren-logo.reference.tsx | app/components/brand/oren-logo.tsx | React source | How the mascot's eyes move and its states, to animate it faithfully | Ref |
| oren-email-mark.png | app/public/oren-email-mark.png | PNG 120×120 | Fallback only (too small for 1080p) | No |
| icon-512.png | app/public/icon-512.png | PNG 512×512 | Fallback app icon | Partly |

There's no standalone "OREN" wordmark file. The site sets it in type (Onest semibold, 0.16em tracking). The film should do the same.

## Wrapped story paintings (`assets/scenes/`): the main art
| File | Original | Size | Use | Ready |
|---|---|---|---|---|
| scenes/{intro,trades,top,rhythm,night,persona,crypto,finale}.webp | app/public/wrapped/scenes/ | 1080×1920 WebP | Vertical film backgrounds, one per beat | Ready (WebP is lossy, so avoid pushing in past 110%) |
| scenes/wide/*.webp (+ persona.jpg) | app/public/wrapped/scenes/wide/ | 1920×1080 | 16:9 cut, and the panorama plate for camera travel | Ready |

## Wrapped share-image look (`assets/grain/`, `assets/screenshots/`)
| File | Original | Size | Use | Ready |
|---|---|---|---|---|
| grain/grain-{card,dusk,gold,lilac,rose,teal}.jpg | app/public/wrapped/grain/ | 1080×1920 JPG | Dark colour fields behind the stats and card (the after-dark half of the film) | Ready |
| screenshots/wrapped-{intro,trades,top,month,fees,rank,persona,card}.jpg | app/public/wrapped/examples/ | 720×1280 JPG | Layout reference for the rebuilt scenes, and an optional "share" montage (too small for full frame) | Ref / montage only. **They contain example numbers.** |

## Audio (`assets/audio/`)
| File | Original | Format | Use | Ready |
|---|---|---|---|---|
| golden-hour.mp3 | app/public/wrapped/golden-hour.mp3 | MP3, 60 s, 120 BPM | Recommended score: the product's own Wrapped track. The drop is at 16.104 s (bar 9). | Ready to cut, but needs your approval to reuse and an ear check. It's lossy MP3. I haven't listened to it. |

## Brand world (`assets/brand/`)
| File | Original | Size | Use | Ready |
|---|---|---|---|---|
| oren-editorial-landscape-hero.webp | app/public/ | 1672×941 | Brand valley, an alternative closing plate | Ready (16:9 only) |
| agents-coastal-garden-hero.webp, oren-market-landscape-hero.webp, oren-error-landscape.png | app/public/ | various | Backups, not needed | Ready |
| landing/*.webp/png (valley-fork, roadmap-valley 1182×2100 vertical, login-valley, autonomous-meadow, lost-trail, valley-watergate, valley-skyline) | app/public/landing/ | various | roadmap-valley is the only vertical brand painting, an alternative end plate | Ready |
| brand-guide.md | .agents/skills/brand-graphics/brand.md | MD | Colour, type and voice rules | Ref |
| brand-data.reference.ts | app/app/brand/brand-data.ts | TS | Exact hex tokens | Ref |

## Product UI (`assets/product-ui/`)
| File | Original | Size | Use | Ready |
|---|---|---|---|---|
| pick-stocks-v2, review-trade-v2, approve-trade-v2 .webp | app/public/landing/trading-steps/ | 960×640 | Not planned. Wrapped is the subject, not trading. | Too small for full frame |
| stock-charts-upgrade.webp, withdraw-stock-landscape.webp | app/public/changelog/ | ~1600×900 | Not planned | Ready |

**Gap:** there's no capture of the live Wrapped story UI (progress bars, Share button, kind picker). The preview at pr-191.preview.oren.finance is behind a tester password and sign-in, and I didn't get past it. For production, either screen-record it once you're signed in, or rebuild the scenes from code. They're simple: a painting, a kicker, a headline and Inter type.

## Icons (`assets/icons/`)
| File | Original | Size | Use | Ready |
|---|---|---|---|---|
| stock-nvidia/apple/tesla/microsoft.png | app/public/landing/ | 400×400 | Ticker discs in the receipts hook, and "Your number one" (example) | Ready. These are company trademarks, so use them only in the factual ticker context the site already uses. |
| sol.png | app/public/wrapped/sol.png | 256×256 | Crypto word swap | Ready |
| Interface icons | lucide-react / Hugeicons (code) | vector | Share and play glyphs, if any are needed | Not copied. Render from the package. |

## Integrations (`assets/integrations/`)
SVGs for Solana, Jupiter, Alchemy, tokens, Privy, Claude, Codex, Cursor, Grok, Gloam, Titan and USDC, plus `sources.json`. **None are planned for the film.** Wrapped is first-party, and a partner logo would imply an endorsement the brief can't verify. Solana could appear as a "Read from Solana" attribution if you want it, using the official mark.

## Charts (`assets/charts/`)
blog-nvidia-sell-rules-chart.png (1200×1200). Not planned. It's NVIDIA price content, unrelated to Wrapped.

## Typography (not downloaded)
| Font | Role | Source | Licence |
|---|---|---|---|
| Inter (400–700) | Wrapped story and share images | npm `@fontsource/inter` (used in app/next.config.ts tracing) | SIL OFL 1.1 |
| Onest Variable | Oren words and wordmark | npm `@fontsource-variable/onest` | SIL OFL 1.1 |
| Geist Variable | Numbers (tabular) | npm `geist` | SIL OFL 1.1 |

These aren't in `assets/typography/` because `node_modules` isn't installed in the checkout, and downloading needs your OK. Install them in the render project when production starts.

## References (`assets/references/`)
The Oren "Continuous Product Motion" skill and its benchmark (`drip-v4-contact-sheet.jpg`, `benchmark.md`, `motion-recipes.md`, `kinetic-type-and-reveals.md`, `review-and-delivery.md`). Also the brand post references (`scene-post.jpg`, `plain-post.jpg`, and `price-alerts-v2.jpg`, an old style not to match). The public Drip film is at https://oren.finance/videos/oren-drip-continuous-v4.mp4 (not downloaded).

## Not found or not accessible
- The "PRL" link from the brief was a placeholder, so I couldn't open it. The repo has no `prd.md` in this checkout.
- The Wrapped story UI capture, as above.
- Verified usage metrics for Wrapped. It isn't live yet, so there are none.
- An existing Wrapped motion film. The product renders its own MP4 from the share frames (`app/lib/wrapped-video.ts`), and that's the closest reference.
