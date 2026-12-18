#!/usr/bin/env python3
"""Contact sheets for finding shots in long archive films.

  sheet.py out.png SOURCE.mp4 --every 10          # one frame every 10 s across the whole film
  sheet.py out.png SOURCE.mp4 --from 240 --to 330 --every 2
  sheet.py out.png SOURCE.mp4 12.5 40 66.95        # exact times

Each tile is stamped with its source time (or the times are printed per row when ffmpeg lacks drawtext).
Needs ffmpeg and ffprobe.
"""
import os, subprocess, sys, tempfile


def duration(src):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src],
                         capture_output=True, text=True).stdout
    return float(out.strip())


def main():
    a = sys.argv[1:]
    if len(a) < 3:
        sys.exit(__doc__)
    out, src, rest = a[0], a[1], a[2:]
    if "--every" in rest:
        every = float(rest[rest.index("--every") + 1])
        lo = float(rest[rest.index("--from") + 1]) if "--from" in rest else 0.0
        hi = float(rest[rest.index("--to") + 1]) if "--to" in rest else duration(src) - 0.5
        times, t = [], lo
        while t <= hi:
            times.append(round(t, 2))
            t += every
    else:
        times = [float(x) for x in rest]
    tmp = tempfile.mkdtemp()
    has_text = "drawtext" in subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True).stdout
    fit = "scale=320:240:force_original_aspect_ratio=decrease,pad=320:240:(ow-iw)/2:(oh-ih)/2"
    for i, t in enumerate(times):
        vf = fit
        if has_text:
            label = f"{int(t // 60)}\\:{t % 60:05.2f}  ({t:.2f}s)"
            vf += f",drawtext=text='{label}':x=6:y=6:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.6"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", src, "-frames:v", "1", "-vf", vf,
                        os.path.join(tmp, f"{i:04d}.png")], check=True)
    cols = min(6, len(times))
    rows = (len(times) + cols - 1) // cols
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "1", "-i", os.path.join(tmp, "%04d.png"),
                    "-vf", f"tile={cols}x{rows}:padding=4", "-frames:v", "1", out], check=True)
    print(out, f"({len(times)} frames, {cols}x{rows}, left to right, top to bottom)")
    if not has_text:  # this ffmpeg cannot stamp text, so print the tile times instead
        for r in range(rows):
            print("  row", r + 1, ":", " ".join(f"{t:.2f}" for t in times[r * cols:(r + 1) * cols]))


main()
