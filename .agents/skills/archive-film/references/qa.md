# QA

## Every render

```bash
python3 $S/scan.py renders/film-vN.mp4         # picture events + loudness
python3 $S/scan.py renders/film-vN.mp4 44 3    # zoom into a changed window
```
- Every picture event should be a cut or a move you meant. `FLASH?` means two events within 0.5 s: either remove the insert or hold it.
- Compare against the previous version's scan. A new event is a regression until you've explained it.
- Snapshot the changed moments and look at them. With HyperFrames: `hyperframes snapshot --at 45.3,45.6,46 --no-end -o snaps/fixN`.
- Lint and check the composition (`hyperframes check`). Tween only transforms and opacity, and never layout properties.

## Fresh-eyes review

After each major version, spawn one reviewer subagent with no context from you. Give it:
- the render path, and contact sheets at 20 to 26 key times;
- what it can't hear: each voice line with its time, and the music's stops and hits;
- what is intentional, and what earlier rounds already fixed, so it doesn't raise them again;
- the brief: "Harsh motion director. At most 6 issues, P0 (broken, wrong, unreadable, clipped, misread story beat) or P1 (clearly weakens it). Format `t=Xs · where · problem → exact change`. Verify every claim on real frames with ffmpeg before reporting. Say 'No P0' plainly. No praise. Don't edit files."

Fix the P0s and P1s, write them into `REVIEW.md` (including the ones you didn't take, and why), render, and scan again.

Reviewers find real errors every round: rule text that contradicted the trade, a timestamp outside market hours, a chart that contradicted its verdict, a hit landing on an empty card. They can't hear the music, though. Only the person can judge that, so ask them about sound specifically.

## Before handing over

- [ ] No em dashes, hype words, invented numbers, or returns or performance claims, in the film or the caption.
- [ ] Every on-screen label (years, names) matches the source pages.
- [ ] Status copy is true for a stranger today.
- [ ] Text minimum size 28 px at 1080p, and on-screen time at least (words ÷ 3) + 1 s.
- [ ] Captions or subtitles cover every voice line.
