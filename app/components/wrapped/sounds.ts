/**
 * The story's sound effects, synthesized with Web Audio so there's nothing to download.
 * They're the teaser film's sounds (render/sfx.sh) rebuilt live: a tick for a tap, a swish
 * as a scene changes, a noise swell into the drop, a bell for the reveal and the finale,
 * and a click for a button. They sit under the music, never over it.
 */

export type Cue = "tick" | "click" | "swish" | "rise" | "bell";

/** How loud the effects sit against the music, 0 to 1. */
const LEVEL = 0.32;

/** White noise, made once per context. A fixed seed keeps every sound the same each time. */
function noiseBuffer(ctx: AudioContext, seconds: number) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let state = 12345;
  for (let i = 0; i < data.length; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (state / 0x3fffffff - 1) * 0.9;
  }
  return buffer;
}

/** Decaying sine partials: [frequency, amplitude, decay per second]. */
function chime(ctx: AudioContext, out: AudioNode, at: number, length: number, partials: Array<[number, number, number]>) {
  for (const [frequency, amplitude, decay] of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(amplitude, at);
    // Exponential decay, as in the film's exp(-t*k).
    gain.gain.setTargetAtTime(0, at, 1 / decay);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length);
  }
}

/** A burst of filtered noise with an attack and release (seconds). */
function hiss(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, at: number, filter: BiquadFilterType, frequency: number, q: number, attack: number, hold: number, release: number, peak: number) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = filter;
  band.frequency.value = frequency;
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.setValueAtTime(peak, at + attack + hold);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  source.connect(band).connect(gain).connect(out);
  source.start(at);
  source.stop(at + attack + hold + release + 0.02);
}

export function createSounds(context: () => AudioContext | undefined) {
  let noise: AudioBuffer | undefined;
  let out: GainNode | undefined;
  let owner: AudioContext | undefined;

  return {
    play(cue: Cue) {
      const ctx = context();
      if (!ctx || ctx.state !== "running") return;
      if (owner !== ctx) {
        owner = ctx;
        noise = noiseBuffer(ctx, 1);
        out = ctx.createGain();
        out.gain.value = LEVEL;
        out.connect(ctx.destination);
      }
      const at = ctx.currentTime + 0.005;
      const bus = out!;
      if (cue === "tick") chime(ctx, bus, at, 0.12, [[2200, 0.55, 85], [4400, 0.25, 140]]);
      else if (cue === "click") hiss(ctx, bus, noise!, at, "highpass", 1800, 0.7, 0.002, 0.004, 0.05, 0.9);
      // A width of two octaves around the centre is a Q of about 0.67.
      else if (cue === "swish") hiss(ctx, bus, noise!, at, "bandpass", 900, 0.67, 0.08, 0.02, 0.4, 0.55);
      else if (cue === "rise") hiss(ctx, bus, noise!, at, "bandpass", 1400, 0.67, 0.42, 0.02, 0.11, 0.7);
      else chime(ctx, bus, at, 1.3, [[1320, 0.7, 9], [1980, 0.35, 12]]);
    },
  };
}
