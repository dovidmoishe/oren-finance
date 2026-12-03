#!/bin/bash
# Synthesizes the five UI sounds into cache/sfx/ with ffmpeg alone (no samples, no downloads).
# Noise sounds use fixed seeds, so every run writes the same files. Run from videos/oren-wrapped-teaser/. mix.sh calls this automatically when cache/sfx is missing.
set -e
F=render/node_modules/ffmpeg-static/ffmpeg; S=cache/sfx
mkdir -p "$S"
# tick: short two-partial sine ping on the "Your…" lines and trader types
$F -v error -y -f lavfi -i "aevalsrc='0.55*sin(2*PI*2200*t)*exp(-t*85)+0.25*sin(2*PI*4400*t)*exp(-t*140)':s=48000:d=0.09" -ac 2 $S/tick.wav
# click: 60 ms of high-passed white noise for the first receipt landing
$F -v error -y -f lavfi -i "anoisesrc=d=0.06:c=white:a=0.9:r=48000:seed=11" -af "highpass=f=1800,afade=t=out:st=0.004:d=0.05:curve=exp" -ac 2 $S/click.wav
# rise: band-passed pink-noise swell into the drop
$F -v error -y -f lavfi -i "anoisesrc=d=0.55:c=pink:a=0.8:r=48000:seed=12" -af "bandpass=f=1400:width_type=o:w=2,afade=t=in:d=0.42:curve=exp,afade=t=out:st=0.44:d=0.11" -ac 2 $S/rise.wav
# swish: card fans and end cards
$F -v error -y -f lavfi -i "anoisesrc=d=0.5:c=pink:a=0.7:r=48000:seed=13" -af "bandpass=f=900:width_type=o:w=2,afade=t=in:d=0.08,afade=t=out:st=0.1:d=0.4:curve=exp" -ac 2 $S/swish.wav
# bell: soft two-partial chime under the end-card sub line
$F -v error -y -f lavfi -i "aevalsrc='0.7*sin(2*PI*1320*t)*exp(-t*9)+0.35*sin(2*PI*1980*t)*exp(-t*12)':s=48000:d=1.2" -ac 2 $S/bell.wav
echo "sfx written to $S"
