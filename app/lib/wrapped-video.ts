import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** One bar of "Golden Hour" (120 BPM). Keep in step with components/wrapped/track.ts. */
const BAR = 2;
/** The track's drop, in seconds; the second frame (the trade count) lands on it. */
const DROP = 0.104 + 8 * BAR;
const FADE = 0.45;
const TRACK = join(process.cwd(), "public", "wrapped", "golden-hour.mp3");
/** 720 × 1280: stories and posts take it at full screen, and it encodes in well under a minute on one core. */
const OUT_W = 720;
const OUT_H = 1280;
const FPS = 30;

/**
 * The story's sound effects (components/wrapped/sounds.ts), synthesized by ffmpeg: a swish on
 * each cut and a bell on the last frame, mixed under the music.
 */
const SWISH = "anoisesrc=d=0.5:c=pink:a=0.7:r=48000:seed=13";
const SWISH_SHAPE = "bandpass=f=900:width_type=o:w=2,afade=t=in:d=0.08,afade=t=out:st=0.1:d=0.4:curve=exp";
const BELL = "aevalsrc='0.7*sin(2*PI*1320*t)*exp(-t*9)+0.35*sin(2*PI*1980*t)*exp(-t*12)':s=48000:d=1.2";
const SFX_LEVEL = 0.45;

/** Bars each frame holds: the opening and the last two get room, the middle ones move on the bar. */
function barsFor(index: number, count: number) {
  return index === 0 || index >= count - 2 ? 2 : 1;
}

/**
 * Turns the story frames (1080 × 1920 PNGs) into a 720 × 1280 MP4 for stories and posts: a slow
 * push on each frame, soft cross-fades on the bar line, and the soundtrack with the cut to
 * the trade count on its drop.
 */
export async function encodeWrappedVideo(frames: ArrayBuffer[]) {
  const durations = frames.map((_, index) => barsFor(index, frames.length) * BAR);
  const seconds = durations.reduce((sum, value) => sum + value, 0);
  // Start the music so the first cut lands on the drop.
  const audioStart = Math.max(0, DROP - durations[0]);
  const dir = await mkdtemp(join(tmpdir(), "oren-wrapped-"));
  try {
    const inputs: string[] = [];
    const filters: string[] = [];
    for (const [index, frame] of frames.entries()) {
      const file = join(dir, `frame-${index}.png`);
      await writeFile(file, new Uint8Array(frame));
      const last = index === frames.length - 1;
      inputs.push("-i", file);
      // One still in, scaled once; zoompan then makes every frame of the push from it. Scaling a
      // looped input per frame instead cost minutes on a half-CPU replica and hit the timeout.
      // Twice the output size, so the push moves in sub-pixel steps instead of jittering.
      const count = Math.round((durations[index] + (last ? FADE / 2 : FADE)) * FPS);
      filters.push(
        `[${index}:v]scale=${OUT_W * 2}:${OUT_H * 2}:flags=lanczos,zoompan=z='1+0.0006*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${count}:s=${OUT_W}x${OUT_H}:fps=${FPS},setsar=1,format=yuv420p[b${index}]`,
      );
    }
    let previous = "b0";
    let offset = 0;
    for (let index = 1; index < frames.length; index++) {
      offset += durations[index - 1];
      const output = index === frames.length - 1 ? "video" : `x${index}`;
      filters.push(`[${previous}][b${index}]xfade=transition=fade:duration=${FADE}:offset=${(offset - FADE / 2).toFixed(2)}[${output}]`);
      previous = output;
    }
    if (frames.length === 1) filters.push("[b0]null[video]");
    const music = frames.length;
    const cuts: number[] = [];
    for (let index = 1, at = 0; index < frames.length; index++) cuts.push((at += durations[index - 1]) - FADE / 2);
    filters.push(`[${music}:a]aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:d=0.3[song]`);
    const effects: string[] = [];
    if (cuts.length) {
      filters.push(`[${music + 1}:a]${SWISH_SHAPE},aformat=channel_layouts=stereo,asplit=${cuts.length}${cuts.map((_, i) => `[w${i}]`).join("")}`);
      cuts.forEach((at, i) => {
        const ms = Math.round(at * 1000);
        filters.push(`[w${i}]adelay=${ms}|${ms}[sw${i}]`);
        effects.push(`[sw${i}]`);
      });
    }
    const bellMs = Math.round((cuts.at(-1) ?? 0) * 1000 + FADE * 500);
    filters.push(`[${music + 2}:a]aformat=channel_layouts=stereo,adelay=${bellMs}|${bellMs}[bell]`);
    effects.push("[bell]");
    filters.push(`${effects.join("")}amix=inputs=${effects.length}:duration=longest:normalize=0,volume=${SFX_LEVEL}[sfx]`);
    filters.push(`[song][sfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95,afade=t=out:st=${(seconds - 1.5).toFixed(2)}:d=1.5[audio]`);
    const output = join(dir, "wrapped.mp4");
    await run(
      "ffmpeg",
      [
        "-nostdin", "-hide_banner", "-loglevel", "error", "-filter_complex_threads", "1",
        ...inputs, "-ss", audioStart.toFixed(3), "-i", TRACK,
        "-f", "lavfi", "-i", SWISH, "-f", "lavfi", "-i", BELL,
        "-filter_complex", filters.join(";"), "-map", "[video]", "-map", "[audio]",
        "-t", String(seconds), "-r", String(FPS),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", "-preset", "veryfast", "-crf", "19",
        "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output,
      ],
      { timeout: 120_000, killSignal: "SIGKILL" },
    );
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
