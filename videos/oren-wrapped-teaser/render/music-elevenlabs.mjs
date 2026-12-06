#!/usr/bin/env node
// Generates a new score for the Oren Wrapped teaser with the ElevenLabs Music API.
//
// It is safe by default: with no flags it prints the request it would send and whether a key is
// set (never the key itself). Nothing is sent and nothing is billed.
//
//   node render/music-elevenlabs.mjs                                     # offline plan
//   node render/music-elevenlabs.mjs --generate --allow-paid-request     # one paid request
//   node render/music-elevenlabs.mjs --generate --allow-paid-request --mode prompt --name v2
//
// Key: export ELEVENLABS_API_KEY in your own shell first. Don't paste it into chat, flags or files.
// Output: cache/music/oren-wrapped-<name>.mp3 (v1 is kept as assets/audio/oren-wrapped-elevenlabs-v1.mp3) plus a .json sidecar (request, bytes, sha256).
// Then: MUSIC=assets/audio/oren-wrapped-elevenlabs-v1.mp3 MUSIC_START=0 bash render/mix.sh
//
// API (checked against ElevenLabs docs, Dec 2026; recheck if a request is refused):
//   POST https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192
//   body: { model_id: "music_v1", composition_plan } or { model_id, prompt, music_length_ms }
//   Generated music is subject to your ElevenLabs plan's usage terms. Check commercial
//   rights on your plan before publishing.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (k) => args.includes('--' + k);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const MODE = opt('mode', 'plan'); // "plan" = section-by-section composition plan; "prompt" = one text prompt
const NAME = opt('name', 'v1');
if (!/^[\w.-]+$/.test(NAME)) throw Error('Use a plain --name (letters, numbers, dot, dash).');
const ENDPOINT = 'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192';

// The film's grid: 120 BPM, 1 bar = 2 s, 22 s total. The drop must land on 8.0 s, where the
// frame goes full-bleed on "2026, wrapped."
const GLOBAL = [
  'instrumental', 'warm future house', 'golden hour', '120 bpm', '4/4',
  'punchy kick', 'crisp claps', 'plucky synth hook', 'round analog bass', 'bright lush chords',
  'confident', 'uplifting', 'polished modern production',
];
const AVOID = ['vocals', 'singing', 'spoken word', 'lyrics', 'dubstep', 'trap hi-hats', 'lo-fi hiss', 'cinematic orchestra', 'long reverb tails'];

const PLAN = {
  positive_global_styles: GLOBAL,
  negative_global_styles: AVOID,
  sections: [
    // 0–8 s: the receipts hook and "Your…" lines. Tension, a filtered hook and ticking percussion.
    { section_name: 'Build', duration_ms: 8000, lines: [],
      positive_local_styles: ['filtered intro', 'muted plucks', 'ticking hi-hats', 'riser building over four bars', 'short silence on the last eighth note'],
      negative_local_styles: ['full kick', 'big bass'] },
    // 8–16 s: the drop: "2026, wrapped." then the stock and crypto card fans.
    { section_name: 'Drop', duration_ms: 8000, lines: [],
      positive_local_styles: ['full drop on beat one', 'four-on-the-floor kick', 'groovy bass', 'memorable synth hook', 'high energy'],
      negative_local_styles: ['breakdown', 'tempo change'] },
    // 16–22 s: the end card. Keep the groove, then a clean final hit and a short tail.
    { section_name: 'Ending', duration_ms: 6000, lines: [],
      positive_local_styles: ['hook continues for one bar', 'clean final chord hit at the start of the last bar', 'short natural decay', 'resolved ending'],
      negative_local_styles: ['fade out', 'loop', 'abrupt cut mid-note'] },
  ],
};
const PROMPT = 'Instrumental warm future house at exactly 120 BPM, 22 seconds, golden-hour mood, confident and uplifting. ' +
  '0 to 8 seconds: filtered build with muted plucks, ticking hats and a four-bar riser, with a tiny silence just before 8 seconds. ' +
  'At exactly 8 seconds: full drop with a punchy four-on-the-floor kick, round analog bass and a catchy plucky synth hook. ' +
  '16 to 22 seconds: hook continues, then one clean final chord hit around 20 seconds with a short natural decay. No vocals, no fade-out.';

const body = MODE === 'prompt'
  ? { model_id: 'music_v1', prompt: PROMPT, music_length_ms: 22000 }
  : { model_id: 'music_v1', composition_plan: PLAN };
const total = MODE === 'prompt' ? 22000 : PLAN.sections.reduce((s, x) => s + x.duration_ms, 0);
if (total !== 22000) throw Error(`Sections add up to ${total} ms, expected 22000.`);

const outDir = path.resolve('cache/music');
const out = path.join(outDir, `oren-wrapped-${NAME}.mp3`);
const key = process.env.ELEVENLABS_API_KEY;

if (!flag('generate')) {
  console.log(JSON.stringify({ mode: 'offline plan (nothing sent)', endpoint: ENDPOINT, key_configured: !!key, output: path.relative(process.cwd(), out), request: body }, null, 2));
  console.log('\nTo generate (one paid request): node render/music-elevenlabs.mjs --generate --allow-paid-request' + (MODE === 'prompt' ? ' --mode prompt' : '') + ` --name ${NAME}`);
  process.exit(0);
}
if (!flag('allow-paid-request')) throw Error('Refusing: add --allow-paid-request to confirm one billed ElevenLabs request.');
if (!key) throw Error('ELEVENLABS_API_KEY is not set in this shell. Export it yourself; do not pass it as a flag.');
if (existsSync(out)) throw Error(`${out} exists. Use a new --name so earlier takes are kept.`);

await mkdir(outDir, { recursive: true });
console.log(`Requesting ${total / 1000}s of music (${MODE})…`);
const res = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(300_000),
});
if (!res.ok) {
  // Print the service's error text only; it never contains the key.
  const text = (await res.text()).slice(0, 800);
  throw Error(`ElevenLabs answered ${res.status}: ${text}`);
}
const bytes = Buffer.from(await res.arrayBuffer());
if (bytes.length < 10_000) throw Error(`Response is only ${bytes.length} bytes; not saving it as audio.`);
await writeFile(out, bytes);
const sha256 = createHash('sha256').update(bytes).digest('hex');
await writeFile(out.replace(/\.mp3$/, '.json'), JSON.stringify({
  created: new Date().toISOString(), endpoint: ENDPOINT, request: body, bytes: bytes.length, sha256,
  song_id: res.headers.get('song-id') ?? undefined, note: 'Generated by ElevenLabs Music. Check plan terms before commercial use.',
}, null, 2));
console.log(`Saved ${path.relative(process.cwd(), out)} (${((await stat(out)).size / 1024).toFixed(0)} KB, sha256 ${sha256.slice(0, 12)}…)`);
console.log(`Next: listen, check the drop sits at 8.0 s, then  MUSIC=${path.relative(process.cwd(), out)} MUSIC_START=0 bash render/mix.sh`);
