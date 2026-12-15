// Traces the landing painting's skyline into a mask: white sky above it, black land below.
// The hero's stock ridge is drawn through this mask so it rises behind the painted mountains.
// Run from apps/web/: node scripts/generate-valley-skyline.mjs   (sharp is available through Next.js)
import sharp from "sharp";

const SOURCE = "public/oren-editorial-landscape-hero.webp";
const OUTPUT = "public/landing/valley-skyline.png";
const SCALE = 0.5;
const FEATHER = 1.2;

const { data, info } = await sharp(SOURCE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;

function lightness(r, g, b) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (l > 0.5 ? 2 - max - min : max + min);
  return { s, l };
}

/** Sky is very light, or a strongly saturated warm or blue light; painted mountains are muted. */
function isSky(index) {
  const { s, l } = lightness(data[index], data[index + 1], data[index + 2]);
  return l > 0.84 || (s > 0.5 && l > 0.7);
}

// No painted land rises above SKY_TOP, so the search starts there. For each column the skyline is
// the first run of land below it; holes in clouds don't count.
const SKY_TOP = 0.235;
const skyline = new Float64Array(width);
for (let x = 0; x < width; x++) {
  let y = Math.round(height * SKY_TOP);
  let run = 0;
  for (; y < height * 0.5; y++) {
    run = isSky((y * width + x) * 3) ? 0 : run + 1;
    if (run >= 4) break;
  }
  skyline[x] = y - run;
}

// Smooth the profile slightly so brush texture doesn't make the edge stair-step.
const smooth = Array.from(skyline, (_, x) => {
  let sum = 0;
  let count = 0;
  for (let k = -3; k <= 3; k++) {
    const value = skyline[x + k];
    if (value !== undefined) { sum += value; count++; }
  }
  return sum / count;
});

const outWidth = Math.round(width * SCALE);
const outHeight = Math.round(height * SCALE);
const mask = Buffer.alloc(outWidth * outHeight);
for (let x = 0; x < outWidth; x++) {
  const edge = smooth[Math.min(width - 1, Math.round(x / SCALE))] * SCALE;
  for (let y = 0; y < outHeight; y++) {
    const t = Math.min(1, Math.max(0, (edge - y) / FEATHER + 0.5));
    mask[y * outWidth + x] = Math.round(t * 255);
  }
}

await sharp(mask, { raw: { width: outWidth, height: outHeight, channels: 1 } }).png({ compressionLevel: 9 }).toFile(OUTPUT);
const top = Math.min(...smooth);
const bottom = Math.max(...smooth);
console.log(`${OUTPUT}: ${outWidth}x${outHeight}, skyline between y=${top.toFixed(0)} and y=${bottom.toFixed(0)} (painting px)`);
