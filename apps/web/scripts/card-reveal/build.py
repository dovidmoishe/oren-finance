"""Rebuild the shared plate with HyperFrames and FFmpeg. Run from any directory."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import shutil
import subprocess

source = Path(__file__).resolve().parent
app = source.parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--hyperframes", default="hyperframes")
args = parser.parse_args()

# A short foil rip with three uneven transients, air on the rotation, and a resolving
# two-note chime when the face catches the light. All source sounds are synthesized.
sounds = [
    ("anoisesrc=color=pink:d=0.48:seed=17", "bandpass=f=1200:w=1350,afade=t=in:d=.19,afade=t=out:st=.19:d=.29", .37, 0),
    ("anoisesrc=color=white:d=0.31:seed=8", "highpass=f=2000,lowpass=f=9100,tremolo=f=45:d=.64,afade=t=in:d=.016,afade=t=out:st=.08:d=.23", .24, 765),
    ("sine=f=98:d=0.22", "afade=t=in:d=.009,afade=t=out:st=.016:d=.20", .88, 868),
    ("anoisesrc=color=pink:d=0.63:seed=21", "bandpass=f=1900:w=2400,afade=t=in:d=.31,afade=t=out:st=.31:d=.32", .52, 1450),
    ("sine=f=783.99:d=0.82", "afade=t=in:d=.008,afade=t=out:st=.035:d=.785", .60, 2070),
    ("sine=f=1174.66:d=1.12", "afade=t=in:d=.010,afade=t=out:st=.04:d=1.08", .43, 2190),
]

with TemporaryDirectory() as temp:
    work = Path(temp)
    assets = work / "assets"
    assets.mkdir()
    for name in ("meadow.jpg", "foil-pack.webp"):
        shutil.copy(app / "public/card" / name, assets)
    shutil.copy(app / "public/oren-mark.svg", assets)
    shutil.copy(app / "node_modules/@fontsource/onest/files/onest-latin-500-normal.woff", assets / "onest.woff")
    shutil.copy(source / "index.html", work)
    subprocess.run([args.hyperframes, "lint", temp], check=True)
    plate = work / "plate.mp4"
    subprocess.run([args.hyperframes, "render", temp, "--output", str(plate), "--workers", "1",
                    "--quality", "delivery", "--experimental-fast-capture=false"], check=True)
    command = ["ffmpeg", "-v", "error", "-y", "-i", str(plate)]
    filters = []
    for index, (sound, shaping, volume, delay) in enumerate(sounds, 1):
        command += ["-f", "lavfi", "-i", sound]
        filters.append(f"[{index}:a]{shaping.replace('=.', '=0.')},volume={volume},adelay={delay}:all=1[a{index}]")
    tracks = "".join(f"[a{i}]" for i in range(1, len(sounds) + 1))
    filters.append(f"{tracks}amix=inputs={len(sounds)}:normalize=0,volume=8dB,apad=whole_dur=6[mix]")
    subprocess.run(command + ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[mix]",
                              "-t", "6", "-c:v", "copy", "-c:a", "aac", "-ar", "44100", "-b:a", "96k",
                              "-movflags", "+faststart", str(app / "public/card/pack-opening.mp4")], check=True)
