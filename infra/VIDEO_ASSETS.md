# Public video delivery

## Portfolio changelog media (November 2026)

The November 14 personalization entry uses `oren-morning-brief-v8-1080p.mp4`
and `oren-morning-brief-v8-poster.png`. The November 17 workspace entry uses
`oren-workspace-v1.mp4` and `oren-workspace-poster.png`. The dates follow the
reviewed film dates, not the date these entries were authored.

All four assets are listed in `videos.sha256` and belong under
`app/public/videos/` locally and `/opt/oren/media/videos` in production.
Sources are `videos/oren-morning-brief/renders/` and
`videos/oren-workspace-reveal/renders/` in the main checkout. These binaries
remain outside Git. Upload and verify all four before merging the changelog
references; the production manifest gate will reject missing assets.

The Morning Brief caption explicitly identifies sample figures and pending
email delivery. The announcement does not enable notifications or price alerts.

Video exports and local motion projects stay outside Git history. The token page
uses `/videos/oren-token-explainer-50-percent.mp4` and `/videos/oren-token-poster.jpg`.
For local development, keep both files under `app/public/videos/` (ignored).

Production mounts `/opt/oren/media/videos` read-only into the app container.
The directory persists across image releases. Docker excludes local videos from
its build context. The deployment workflow checks every SHA-256 in
`infra/videos.sha256` before activating a release, so missing or mismatched media
stops deployment rather than publishing a broken player.

Before the first push containing the token page, upload the reviewed assets using
the deployment account and its already verified SSH host key:

```powershell
./infra/upload-videos.ps1 -Destination user@host -Port 22 -DryRun
./infra/upload-videos.ps1 -Destination user@host -Port 22
```

Replace `user@host` and the port with the production deployment destination.
Dry run verifies local hashes without connecting. Upload verifies each remote
temporary file before replacing its destination. It does not restart containers.
Pass `-IdentityFile` with your SSH key path when using a dedicated deployment key.
Keep a separate backup of the ignored source projects and exports.

When revising a video, give the reviewed export a new filename, update the page
and manifest hashes, and upload the matching files before deployment. A new URL
prevents browsers from reusing cached video bytes. Keep older exports on the VPS
for releases that still reference them; media files are not part of container images.

The Titan changelog entry uses `/videos/oren-powered-by-titan-lift.mp4` and
`/videos/oren-powered-by-titan-lift-poster.jpg`. Keep the approved 10-second
1080p60 export and its poster in the same local/production video directories.
Both are included in `videos.sha256`; upload and verify them before deploying
the changelog reference. Earlier token-page assets remain required.

The draft Drip changelog entry uses `/videos/oren-drip-continuous-v4.mp4` and
`/videos/oren-drip-poster-v4.jpg`. These are the reviewed 17-second 1080p60 film
and its poster. Keep them under `app/public/videos/` locally; the source export
is `oren-drip-motion/renders/oren-drip-continuous-v4.mp4` in the main checkout.
The manifest includes both assets. Upload and verify them before publishing
the entry; adding this draft does not upload media or activate a release.

The MCP launch changelog entry uses `/videos/oren-mcp-launch-v8-1080p.mp4` and
`/videos/oren-mcp-launch-v8-poster.jpg`. These are the approved 30-second 1080p60
film and its research-frame poster from `oren-mcp-launch/renders/` in the main
checkout. Keep both under `app/public/videos/` locally. Their SHA-256 hashes are
in `videos.sha256`; upload and verify them before merging/deploying the entry.
Preparing the changelog PR does not upload media or activate a release.

The Solana wallet login changelog entry uses `/videos/oren-wallet-login-v3.mp4`
and `/videos/oren-wallet-login-v3-poster.jpg`. The nine-second 1080p60 film
includes the final closing beat at 7.01 seconds. Editable source and export live
under `videos/oren-wallet-login/` in the main checkout. Both files are listed in
`videos.sha256`; upload and verify them before merging this release into the
production branch. The PR stages the content and hashes, not the media upload.

The November 29 autonomous trading waitlist entry uses
`/videos/oren-set-the-rules-v4.mp4` (25-second 1080p60 film) and
`/videos/oren-set-the-rules-v4-poster.jpg` (its end card at 24.5 s). The source
project is `oren-autonomous-film`, export `renders/oren-set-the-rules-v4.mp4`.
Both are listed in `videos.sha256` and were uploaded and hash-verified in
`/opt/oren/media/videos` on December 1. The film labels its rule, limits and
notifications as examples, and the caption says autonomous trading is in development.

The private balance changelog entry uses `/videos/oren-private-balance-v1.mp4`
and `/videos/oren-private-balance-v1-poster.png`. The 10.8-second 1080p60 film
shows sample balances, which the caption says. Editable source and exports live
in the `oren-gloam-film` project (`renders/oren-gloam-v4.mp4`). Both files are
listed in `videos.sha256` and were uploaded and hash-verified on the VPS before
this entry's PR.

The Oren Wrapped teaser uses `/videos/oren-wrapped-teaser-v3.mp4` and
`/videos/oren-wrapped-teaser-v3-poster.jpg`: a 22-second 1080p60 film for the
Wrapped launch (PR 191). Its share cards use illustrative example numbers, not
real users. Unlike earlier films, the motion project is in Git under
`videos/oren-wrapped-teaser/` (render code, assets, SFX recipe, research and
storyboard), and its README rebuilds this film: the same picture and score (the published file's noise SFX were unseeded, so rebuilt audio isn't byte-identical). The MP4 and poster stay
out of Git. Both are listed in `videos.sha256`; upload and hash-verify them on
the VPS before merging anything that ships this manifest line, or the deploy
gate will stop the release.
