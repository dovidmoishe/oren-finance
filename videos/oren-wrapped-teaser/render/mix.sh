#!/bin/bash
# Builds cache/mix.wav (22 s): music + synthesized SFX, loudness-normalized to -14 LUFS, then
# peak-limited to -3 dBFS so the AAC encode stays below 0 dBFS. Run from videos/oren-wrapped-teaser/.
#
#   bash render/mix.sh                                                          # Golden Hour (drop at 8.0 s)
#   MUSIC=assets/audio/oren-wrapped-elevenlabs-v1.mp3 MUSIC_START=0 bash render/mix.sh   # v3 score
#   MUSIC=/path/to/track.mp3 MUSIC_START=<drop time - 8> bash render/mix.sh   # any track
#
# MUSIC_START is where the track is cut from: pick it so the track's drop lands on film 8.0 s.
set -e
F=render/node_modules/ffmpeg-static/ffmpeg; S=cache/sfx
[ -f "$S/bell.wav" ] || bash render/sfx.sh
mkdir -p cache
MUSIC="${MUSIC:-assets/audio/golden-hour.mp3}"; MUSIC_START="${MUSIC_START:-8.104}"
ticks="2000:0.35 3500:0.35 5000:0.35 6500:0.3 6875:0.3 7250:0.3 7625:0.3 11000:0.18 11500:0.18 12000:0.18 12500:0.18 14000:0.18 14500:0.18 15000:0.18 15500:0.18"
n=$(echo $ticks | wc -w | tr -d ' ')
fc="[0:a]aresample=48000,afade=t=in:d=0.04,afade=t=out:st=${FADE_START:-20.4}:d=${FADE_LEN:-1.6}[m];[1:a]adelay=480|480,volume=0.5[c];[2:a]asplit=${n}"
i=0; for x in $ticks; do fc="${fc}[t${i}]"; i=$((i+1)); done; fc="${fc};"
labs=""; i=0
for x in $ticks; do d=${x%%:*}; v=${x##*:}; fc="${fc}[t${i}]adelay=${d}|${d},volume=${v}[a${i}];"; labs="${labs}[a${i}]"; i=$((i+1)); done
fc="${fc}[3:a]adelay=7450|7450,volume=0.45[r];[4:a]asplit=3[w1][w2][w3];[w1]adelay=10080|10080,volume=0.35[s1];[w2]adelay=12980|12980,volume=0.32[s2];[w3]adelay=16120|16120,volume=0.32[s3];[5:a]adelay=17250|17250,volume=0.12[b];[m][c]${labs}[r][s1][s2][s3][b]amix=inputs=$((n+7)):normalize=0:duration=first,atrim=0:22[out]"
$F -v error -y -ss "$MUSIC_START" -t 22 -i "$MUSIC" -i $S/click.wav -i $S/tick.wav -i $S/rise.wav -i $S/swish.wav -i $S/bell.wav -filter_complex "$fc" -map "[out]" -c:a pcm_s24le cache/mix-raw.wav
M=$($F -hide_banner -i cache/mix-raw.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/{/,/}/p')
gi() { echo "$M" | grep "\"$1\"" | sed 's/.*: "\(.*\)".*/\1/'; }
$F -v error -y -i cache/mix-raw.wav -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(gi input_i):measured_TP=$(gi input_tp):measured_LRA=$(gi input_lra):measured_thresh=$(gi input_thresh):offset=$(gi target_offset):linear=true,aresample=48000,aformat=sample_fmts=s32:sample_rates=48000:channel_layouts=stereo" -c:a pcm_s24le cache/mix-norm.wav
$F -v error -y -i cache/mix-norm.wav -af "alimiter=limit=0.708:attack=1:release=50:level=false,aresample=48000" -c:a pcm_s24le cache/mix.wav
$F -hide_banner -i cache/mix.wav -af ebur128=peak=true -f null - 2>&1 | grep -E '^\s+(I|Peak):'
echo "wrote cache/mix.wav"
