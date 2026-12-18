#!/usr/bin/env python3
"""Find where the music really hits, so cuts and impacts land on it (never trust the requested timing).

  onsets.py score.wav                 # strong onsets across the file, plus the bar grid they fit
  onsets.py score.wav 40 50           # only between 40 and 50 s
  onsets.py score.wav 40 50 --env     # also print a 10 ms loudness envelope for that window

Music generators ignore requested section lengths, and an assumed grid can be off by a fifth of a second,
which is enough to make a hit feel wrong. Sync to what this prints. Needs ffmpeg.
"""
import array, math, subprocess, sys
from collections import Counter

SR = 8000


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True).stdout
    pcm = array.array("h")
    pcm.frombytes(raw)
    return pcm


def envelope(pcm, hop=0.01):
    h = int(hop * SR)
    return [math.sqrt(sum(x * x for x in pcm[i:i + h]) / h) + 1 for i in range(0, len(pcm) - h, h)]


def main():
    a = [x for x in sys.argv[1:] if x != "--env"]
    if not a:
        sys.exit(__doc__)
    env = envelope(load(a[0]))
    lo = float(a[1]) if len(a) > 1 else 0.0
    hi = float(a[2]) if len(a) > 2 else len(env) * 0.01
    peak = max(env)
    on = []
    for k in range(8, len(env)):
        t = k * 0.01
        if env[k] > 1.8 * max(env[k - 8:k]) and env[k] > 0.08 * peak and (not on or t - on[-1] > 0.25):
            on.append(round(t, 2))
    sel = [t for t in on if lo <= t <= hi]
    print("onsets:", " ".join(f"{t:.2f}" for t in sel) or "none")
    if len(on) > 3:
        gaps = Counter(round(b - a_, 2) for a_, b in zip(on, on[1:]) if 0.25 < b - a_ < 1.5)
        if gaps:
            g = gaps.most_common(1)[0][0]
            bpm = 60 / g
            while bpm > 160:
                bpm /= 2
            print(f"most common onset gap {g:.2f}s; tempo about {bpm:.0f} BPM (bar of 4 = {240 / bpm:.2f}s)")
    big = sorted(((env[k] / max(env[k - 50:k]), k * 0.01) for k in range(50, len(env)) if lo <= k * 0.01 <= hi), reverse=True)[:3]
    print("biggest arrivals (jump vs previous 0.5 s):", ", ".join(f"{t:.2f}s x{r:.1f}" for r, t in big))
    if "--env" in sys.argv:
        print(" | ".join(f"{k * 0.01:.2f} {20 * math.log10(env[k] / 32768):.0f}" for k in range(int(lo * 100), min(len(env), int(hi * 100)))))


main()
