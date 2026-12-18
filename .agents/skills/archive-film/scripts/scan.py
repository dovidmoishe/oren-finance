#!/usr/bin/env python3
"""Check a render before anyone sees it: picture jumps (flicker, flash cuts, hidden cuts) and loudness.

  scan.py render.mp4                     # whole film
  scan.py render.mp4 44 3                # from 44 s for 3 s
  scan.py render.mp4 --thresh 6          # report frame differences above 6 (default 8; real cuts are ~20-40)

Every jump it lists should be a cut you meant. Two jumps a few frames apart is a flash; a run of small ones
on still footage is flicker. Target loudness for social: about -14 LUFS integrated, true peak at or below -1 dBTP.
Needs ffmpeg.
"""
import re, subprocess, sys


def main():
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    th = float(a[a.index("--thresh") + 1]) if "--thresh" in a else 8.0
    pos = [x for i, x in enumerate(a) if not x.startswith("--") and (i == 0 or a[i - 1] != "--thresh")]
    src = pos[0]
    start = float(pos[1]) if len(pos) > 1 else 0.0
    dur = pos[2] if len(pos) > 2 else None
    fps_s = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", src],
                           capture_output=True, text=True).stdout.strip()
    n, d = (fps_s or "24/1").split("/")
    fps = float(n) / float(d)
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-ss", str(start)] + (["-t", dur] if dur else []) + ["-i", src, "-an", "-vf",
           "tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-"]
    err = subprocess.run(cmd, capture_output=True, text=True).stderr
    vals = [float(v) for v in re.findall(r"YAVG=([0-9.eE+-]+)", err)]
    step = 1 / fps
    jumps = [(start + (i + 1) * step, v) for i, v in enumerate(vals) if v > th]
    # Consecutive jumping frames are one event (a cut followed by motion, or a moving transition).
    events = []
    for t, v in jumps:
        if events and t - events[-1]["end"] <= step * 1.5:
            events[-1]["end"] = t
            events[-1]["peak"] = max(events[-1]["peak"], v)
        else:
            events.append({"start": t, "end": t, "peak": v})
    print(f"picture events above {th:g} (each should be a cut or a move you meant):")
    for i, e in enumerate(events):
        span = f"{e['start']:7.2f}s" + (f" to {e['end']:.2f}s" if e["end"] > e["start"] else "")
        flag = "  <- FLASH? a second event within 0.5 s" if i and e["start"] - events[i - 1]["end"] < 0.5 else ""
        print(f"  {span:<22} peak {e['peak']:5.1f}{flag}")
    if not events:
        print("  none")
    if not dur and start == 0:
        out = subprocess.run(["ffmpeg", "-nostats", "-i", src, "-af", "loudnorm=print_format=summary", "-f", "null", "-"],
                             capture_output=True, text=True).stderr
        for k in ("Input Integrated", "Input True Peak"):
            m = re.search(k + r":\s*([-0-9.inf]+)", out)
            print(f"{k}: {m.group(1) if m else '?'}")


main()
