#!/usr/bin/env python3
"""Cut an archive reel from a JSON shot list, check every shot for hidden source cuts, and optionally tone it.

  reel.py shots.json            # writes the reel, a cuts list, and warns about hidden cuts

shots.json:
{
  "out": "assets/video/act1.mp4",
  "width": 1440, "height": 1080, "fps": 24,      # 4:3 archive window; use 1920x1080 for full frame
  "total": 32.0,                                  # the shot marked "fill" stretches to this length
  "tone": 0.6,                                    # optional: blend toward one sepia tone (0..1) to unify mixed sources
  "sources": {"N": "sources/raw/nations_market_place.mp4", "D": "sources/raw/working_dollars.mp4"},
  "shots": [
    {"src": "N", "at": 128.0, "dur": 2.5, "zoom": 1.06, "note": "packed 1932 floor"},
    {"src": "N", "at": 170.0, "dur": 2.75, "still": true, "note": "intertitle, held"},
    {"src": "V", "at": 500.0, "dur": 0.4, "lift": true, "note": "dark source, lifted"},
    {"src": "N", "at": 905.6, "dur": 2.8, "still": true, "fill": true, "note": "last shot fills to total"}
  ]
}
Options per shot: still (freeze its first frame), zoom (slow push-in to this scale), lift (exposure fix), fill.
Paths are relative to the JSON file. Needs ffmpeg.
"""
import json, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cuts import cuts  # noqa: E402

SEPIA = (0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131)


def tone_args(k):
    ident = (1, 0, 0, 0, 1, 0, 0, 0, 1)
    m = [round((1 - k) * i + k * s, 4) for i, s in zip(ident, SEPIA)]
    names = ("rr", "rg", "rb", "gr", "gg", "gb", "br", "bg", "bb")
    return "colorchannelmixer=" + ":".join(f"{n}={v}" for n, v in zip(names, m))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    spec_path = os.path.abspath(sys.argv[1])
    base = os.path.dirname(spec_path)
    spec = json.load(open(spec_path))
    W, H, FPS = spec.get("width", 1440), spec.get("height", 1080), spec.get("fps", 24)
    total = spec.get("total")
    srcs = {k: os.path.join(base, v) for k, v in spec["sources"].items()}
    out = os.path.join(base, spec["out"])
    tmp = tempfile.mkdtemp()
    parts, log, t, warnings = [], [], 0.0, []
    for i, s in enumerate(spec["shots"]):
        frames = round(total * FPS) - round(t * FPS) if s.get("fill") else round(s["dur"] * FPS)
        dur = frames / FPS
        if not s.get("still"):
            inside = [c for c in cuts(srcs[s["src"]], s["at"], dur, 0.2) if c - s["at"] > 1.5 / FPS]
            if inside:
                warnings.append(f"shot {i + 1} ({s.get('note', s['src'])}): source cut at {inside} inside {s['at']}..{s['at'] + dur:.2f}")
        z = s.get("zoom", 1.0)
        vf = [f"fps={FPS}", f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos", f"crop={W}:{H}", "setsar=1"]
        if s.get("lift"):
            vf.append("eq=gamma=1.6:contrast=1.1:brightness=0.03")
        if z != 1.0:
            vf.append(f"scale=w='{W}*(1+({z}-1)*n/{frames})':h=-2:eval=frame,crop={W}:{H}")
        if s.get("still"):
            vf.insert(0, f"select=eq(n\\,0),loop=loop={frames}:size=1:start=0,setpts=N/{FPS}/TB")
        p = os.path.join(tmp, f"{i:03d}.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(s["at"]), "-i", srcs[s["src"]], "-an", "-vf", ",".join(vf),
                        "-frames:v", str(frames), "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p", p],
                       check=True)
        parts.append(p)
        log.append({"shot": i + 1, "src": s["src"], "at": s["at"], "start": round(t, 3), "dur": round(dur, 3), "note": s.get("note", "")})
        t += dur
    lst = os.path.join(tmp, "list.txt")
    open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    joined = out if not spec.get("tone") else os.path.join(tmp, "joined.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", joined], check=True)
    if spec.get("tone"):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", joined, "-vf", tone_args(float(spec["tone"])), "-c:v", "libx264", "-crf", "14",
                        "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], check=True)
    json.dump(log, open(out.rsplit(".", 1)[0] + ".cuts.json", "w"), indent=1)
    for row in log:
        print(f"{row['start']:7.3f}  {row['dur']:5.2f}s  {row['src']}@{row['at']:<8} {row['note']}")
    print(out, f"{t:.3f}s")
    if warnings:
        print("\nHIDDEN SOURCE CUTS (move the in-point or shorten the shot):")
        print("\n".join(warnings))
        sys.exit(2)


main()
