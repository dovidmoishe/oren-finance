#!/usr/bin/env python3
"""Cut archive voice lines, clean them in one isolation pass, and split them back at the quietest points.

  voices.py cut lines.json        # pads each line, joins them with 1 s gaps -> OUT/src/joined.wav
  voices.py isolate lines.json    # ElevenLabs audio isolation on joined.wav -> OUT/src/isolated.wav
  voices.py split lines.json      # splits isolated.wav (or joined.wav if not isolated) into OUT/<name>.wav

lines.json (paths relative to it; times from word timestamps of a transcript):
{
  "out": "assets/audio/vo",
  "lines": [
    {"name": "facts", "src": "sources/raw/working_dollars.mp4", "in": 566.96, "out": 573.97, "adjust": [0.0, 0.2]}
  ]
}
"adjust" nudges [in, out] in seconds after the word bounds. Check every cut by transcribing it.

Isolation reads ELEVENLABS_API_KEY from the environment, or from the file named by ELEVENLABS_ENV_FILE
(a .env with ELEVENLABS_API_KEY=...). The key is never printed.
"""
import array, json, math, os, subprocess, sys, urllib.request, uuid

PAD, GAP, SR = 1.5, 1.0, 44100


def run(*a):
    subprocess.run(a, check=True)


def api_key():
    k = os.environ.get("ELEVENLABS_API_KEY")
    f = os.environ.get("ELEVENLABS_ENV_FILE")
    if not k and f and os.path.exists(f):
        for line in open(f):
            if line.startswith("ELEVENLABS_API_KEY="):
                k = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not k:
        sys.exit("set ELEVENLABS_API_KEY or ELEVENLABS_ENV_FILE")
    return k


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    cmd, spec_path = sys.argv[1], os.path.abspath(sys.argv[2])
    base = os.path.dirname(spec_path)
    spec = json.load(open(spec_path))
    out = os.path.join(base, spec["out"])
    src_dir = os.path.join(out, "src")
    os.makedirs(src_dir, exist_ok=True)
    if cmd == "cut":
        parts, offs, t = [], [], 0.0
        gap = os.path.join(src_dir, "gap.wav")
        run("ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-t", str(GAP), "-i", f"anullsrc=r={SR}:cl=mono", gap)
        for ln in spec["lines"]:
            a0 = max(0.0, ln["in"] - PAD)
            b0 = ln["out"] + PAD
            p = os.path.join(src_dir, ln["name"] + ".wav")
            run("ffmpeg", "-v", "error", "-y", "-ss", str(a0), "-t", str(b0 - a0), "-i", os.path.join(base, ln["src"]), "-ac", "1", "-ar", str(SR), p)
            offs.append({"name": ln["name"], "at": t, "in": ln["in"] - a0, "out": ln["out"] - a0, "adjust": ln.get("adjust", [0, 0])})
            parts += [p, gap]
            t += (b0 - a0) + GAP
        lst = os.path.join(src_dir, "list.txt")
        open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
        run("ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c:a", "pcm_s16le", os.path.join(src_dir, "joined.wav"))
        json.dump(offs, open(os.path.join(src_dir, "offsets.json"), "w"), indent=1)
        print(os.path.join(src_dir, "joined.wav"))
    elif cmd == "isolate":
        joined = os.path.join(src_dir, "joined.wav")
        body, b = b"", uuid.uuid4().hex
        body += f"--{b}\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"joined.wav\"\r\nContent-Type: audio/wav\r\n\r\n".encode()
        body += open(joined, "rb").read() + f"\r\n--{b}--\r\n".encode()
        req = urllib.request.Request("https://api.elevenlabs.io/v1/audio-isolation", data=body, method="POST",
                                     headers={"xi-api-key": api_key(), "Content-Type": f"multipart/form-data; boundary={b}"})
        mp3 = os.path.join(src_dir, "isolated.mp3")
        with urllib.request.urlopen(req, timeout=600) as r:
            open(mp3, "wb").write(r.read())
        run("ffmpeg", "-v", "error", "-y", "-i", mp3, "-ac", "1", "-ar", str(SR), os.path.join(src_dir, "isolated.wav"))
        print(os.path.join(src_dir, "isolated.wav"))
    elif cmd == "split":
        src = os.path.join(src_dir, "isolated.wav")
        if not os.path.exists(src):
            src = os.path.join(src_dir, "joined.wav")
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-f", "s16le", "-ac", "1", "-ar", "8000", "-"], capture_output=True).stdout
        pcm = array.array("h")
        pcm.frombytes(raw)

        def rms(t, w=0.03):
            i = int(t * 8000)
            seg = pcm[max(0, i - int(w * 4000)): i + int(w * 4000)] or array.array("h", [0])
            return math.sqrt(sum(x * x for x in seg) / len(seg))

        def quietest(lo, hi):
            return min((lo + k * 0.01 for k in range(int((hi - lo) / 0.01) + 1)), key=rms)

        for o in json.load(open(os.path.join(src_dir, "offsets.json"))):
            da, db = o["adjust"]
            s0 = quietest(o["at"] + o["in"] + da - 0.08, o["at"] + o["in"] + da + 0.04)
            e0 = quietest(o["at"] + o["out"] + db - 0.04, o["at"] + o["out"] + db + 0.12)
            d = e0 - s0
            run("ffmpeg", "-v", "error", "-y", "-ss", f"{s0:.3f}", "-t", f"{d:.3f}", "-i", src, "-ac", "1", "-ar", str(SR),
                "-af", f"afade=t=in:d=0.02,afade=t=out:st={d - 0.05:.3f}:d=0.05", os.path.join(out, o["name"] + ".wav"))
            print(f"{o['name']:<12} {d:5.2f}s")
    else:
        sys.exit(__doc__)


main()
