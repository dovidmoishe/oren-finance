#!/usr/bin/env python3
"""List the source's own cuts, so no shot you take straddles one (a hidden cut reads as a flicker).

  cuts.py SOURCE.mp4                       # whole film
  cuts.py SOURCE.mp4 240 30                # from 240 s, for 30 s
  cuts.py SOURCE.mp4 240 30 --thresh 0.15  # more sensitive (dark or soft footage)

Prints absolute source times. Needs ffmpeg.
"""
import re, subprocess, sys


def cuts(src, start=0.0, dur=None, thresh=0.2):
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-ss", str(start)]
    if dur:
        cmd += ["-t", str(dur)]
    cmd += ["-i", src, "-an", "-vf", f"select='gt(scene,{thresh})',showinfo", "-f", "null", "-"]
    err = subprocess.run(cmd, capture_output=True, text=True).stderr
    return [round(start + float(t), 3) for t in re.findall(r"pts_time:([0-9.]+)", err)]


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    th = float(a[a.index("--thresh") + 1]) if "--thresh" in a else 0.2
    pos = [x for i, x in enumerate(a) if not x.startswith("--") and (i == 0 or a[i - 1] != "--thresh")]
    src = pos[0]
    start = float(pos[1]) if len(pos) > 1 else 0.0
    dur = float(pos[2]) if len(pos) > 2 else None
    print(" ".join(f"{t:.2f}" for t in cuts(src, start, dur, th)) or "no cuts")
