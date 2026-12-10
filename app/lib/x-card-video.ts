import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// The reverse in the reusable footage turns edge-on at frame 57. Start the owner's
// face there and carry the flip's momentum into a slow, readable inspection tilt.
// Motion is authored on a 720 × 900 stage and projected onto the 1080 × 1350 export.
const exportScale = 1.5;
const poses = [
  { frame: 57, x: 360, y: 410, yaw: -88, roll: 0, scale: .94 },
  { frame: 69, x: 377, y: 420, yaw: 17, roll: 5, scale: 1.04 },
  { frame: 90, x: 354, y: 430, yaw: -9, roll: -2.8, scale: 1.015 },
  { frame: 119, x: 350, y: 424, yaw: -13, roll: -3.4, scale: 1.035 },
  { frame: 154, x: 364, y: 425, yaw: 6, roll: 1.6, scale: 1.065 },
  { frame: 179, x: 360, y: 423, yaw: 1, roll: .4, scale: 1.055 },
];

function projectCorner(pose: typeof poses[number], right: boolean, bottom: boolean) {
  const yaw = pose.yaw * Math.PI / 180;
  const roll = pose.roll * Math.PI / 180;
  const x = (right ? 249 : -249) * pose.scale;
  const y = (bottom ? 348.5 : -348.5) * pose.scale;
  const perspective = 1200 / (1200 + x * Math.sin(yaw));
  const across = x * Math.cos(yaw);
  return [
    pose.x + perspective * (across * Math.cos(roll) - y * Math.sin(roll)),
    pose.y + perspective * (across * Math.sin(roll) + y * Math.cos(roll)),
  ];
}

// FFmpeg evaluates these eight short curves once per frame, independent of card data.
function positionCurve(values: number[]) {
  let expression = values.at(-1)!.toFixed(2);
  for (let i = poses.length - 2; i >= 0; i--) {
    const start = poses[i].frame;
    const end = poses[i + 1].frame;
    const progress = `clip((in-1-${start})/${end - start},0,1)`;
    const ease = i === 0 ? `1-pow(1-${progress},2.7)` : `(1-cos(PI*${progress}))/2`;
    const step = `${values[i].toFixed(2)}+(${(values[i + 1] - values[i]).toFixed(2)})*(${ease})`;
    expression = `if(lte(in,${end}),${step},${expression})`;
  }
  return expression;
}

const cornerPaths = [0, 1, 2, 3].flatMap((corner) => {
  const points = poses.map((pose) => projectCorner(pose, corner % 2 === 1, corner >= 2));
  return ["x", "y"].map((axis, index) => `${axis}${corner}='${positionCurve(points.map((point) => point[index] * exportScale))}'`);
}).join(":");

/** The glow is a full 1080 × 1350 frame; the caption is this tall strip along the bottom. */
export const CAPTION_HEIGHT = 160;
const layers = [
  // Cast a narrow diagonal reflection across the print as it banks into the light.
  "nullsrc=s=436x1344:r=30:d=0.033,format=rgba,geq=r=255:g=243:b=223:a='54*pow(max(0,1-abs(X-96-0.18*Y)/87),2)'[reflection]",
  "[0:v]scale=1068:1338:flags=lanczos,format=yuva444p,loop=loop=-1:size=1:start=0,setpts=N/(30*TB),split[print][mask]",
  "[mask]alphaextract[alpha]",
  // Two passes: a quick one as the face turns in, then a slower one so the hold keeps moving.
  "[print][reflection]overlay=x='if(lt(t,3.2),-450+1950*clip((t-1.93)/0.75,0,1),-450+1950*clip((t-4.05)/1.25,0,1))':y=0:format=auto[lit]",
  "[lit][alpha]alphamerge,format=yuva444p,pad=1080:1350:6:6:color=black@0[face]",
  `[face]perspective=${cornerPaths}:sense=destination:eval=frame:interpolation=cubic:enable='gte(n,57)'[turned]`,
  "[1:v][turned]overlay=enable='gte(n,57)':format=auto,format=yuv420p[reveal]",
].join(";");

// The rarity glow (a burst as the face turns at frame 57, then a soft halo) is the same for
// every card of a rarity, so it is baked into a copy of the plate once per server and reused.
const glowLayers = [
  "[1:v]format=rgba,loop=loop=-1:size=1:start=0,setpts=N/(30*TB),split[glowA][glowB]",
  "[glowA]fade=t=in:st=1.86:d=0.16:alpha=1,fade=t=out:st=2.12:d=1.15:alpha=1[burst]",
  "[glowB]colorchannelmixer=aa=0.45,fade=t=in:st=2.0:d=0.9:alpha=1[halo]",
  "[0:v][halo]overlay=format=auto[haloed]",
  "[haloed][burst]overlay=format=auto,format=yuv420p[glowing]",
].join(";");

// Per card, only the caption strip is added. It is fully in before the plate's own credit
// line starts fading in at 2.57s, so that line is never seen twice.
const captionLayers = [
  ...layers.split(";").slice(0, -1),
  "[1:v][turned]overlay=enable='gte(n,57)':format=auto[revealed]",
  "[2:v]format=rgba,loop=loop=-1:size=1:start=0,setpts=N/(30*TB),fade=t=in:st=2.2:d=0.34:alpha=1[caption]",
  `[revealed][caption]overlay=y=${1350 - CAPTION_HEIGHT}:format=auto,format=yuv420p[reveal]`,
].join(";");

export type CardVideoOverlays = { glow: ArrayBuffer; caption: ArrayBuffer; glowKey: string };

const glowPlates = new Map<string, Promise<string>>();

/** The plate with this rarity's glow, rendered once and kept in the temp folder. */
function plateWithGlow(glow: ArrayBuffer, key: string, assets: string) {
  const cached = glowPlates.get(key);
  if (cached) return cached;
  const job = (async () => {
    const dir = await mkdtemp(join(tmpdir(), "oren-plate-"));
    const glowPng = join(dir, "glow.png");
    const plate = join(dir, "plate.mp4");
    await writeFile(glowPng, new Uint8Array(glow));
    await run("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-i", join(assets, "pack-opening.mp4"), "-i", glowPng,
      "-filter_complex", glowLayers, "-map", "[glowing]", "-map", "0:a", "-t", "6",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2", "-preset", "veryfast", "-crf", "12", "-c:a", "copy", plate,
    ], { timeout: 180_000, killSignal: "SIGKILL" });
    return plate;
  })();
  job.catch(() => glowPlates.delete(key));
  glowPlates.set(key, job);
  return job;
}

/** About 11 s on a laptop core; a busy shared vCPU can take several times that. */
const ENCODE_TIMEOUT_MS = 90_000;

export async function encodeCardVideo(face: ArrayBuffer, overlays?: CardVideoOverlays) {
  const dir = await mkdtemp(join(tmpdir(), "oren-card-"));
  try {
    const input = join(dir, "face.png");
    const output = join(dir, "reveal.mp4");
    const assets = join(process.cwd(), "public", "card");
    await writeFile(input, new Uint8Array(face));
    let plate = join(assets, "pack-opening.mp4");
    const extras: string[] = [];
    if (overlays) {
      const caption = join(dir, "caption.png");
      [plate] = await Promise.all([plateWithGlow(overlays.glow, overlays.glowKey, assets), writeFile(caption, new Uint8Array(overlays.caption))]);
      extras.push("-i", caption);
    }
    await run("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-filter_complex_threads", "1",
      "-framerate", "30", "-i", input, "-threads", "1", "-i", plate, ...extras,
      "-filter_complex", overlays ? captionLayers : layers, "-map", "[reveal]", "-map", "1:a", "-t", "6", "-r", "30",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", "-preset", "veryfast", "-crf", "16",
      "-c:a", "copy", "-movflags", "+faststart", output,
    ], { timeout: ENCODE_TIMEOUT_MS, killSignal: "SIGKILL" });
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
