/**
 * The Wrapped soundtrack and the story's clock. "Golden Hour" was made for Oren with
 * ElevenLabs Music: 120 BPM, a 16-second build, the drop on bar 9, the outro from 0:47.
 * The story reads its time from the track, so slides change on the bar line, and a tap
 * seeks the music. If audio can't play, a silent clock keeps the same timeline.
 */

import { createSounds, type Cue } from "./sounds";

export const TRACK_SRC = "/wrapped/golden-hour.mp3";
/** Where beat one of bar one falls in the file, measured from the waveform. */
export const FIRST_BEAT = 0.104;
export const BEAT = 0.5;
export const BAR = BEAT * 4;
/** The drop: bar 9. */
export const DROP = FIRST_BEAT + 8 * BAR;
/**
 * The story's timeline can run longer than the 60-second file, so the music loops twenty
 * bars, from bar 29 back to the drop, on the beat grid. The timeline keeps counting up
 * through each loop, so a long story still reaches its finale.
 */
const LOOP_END = FIRST_BEAT + 28 * BAR;
const LOOP_LENGTH = LOOP_END - (FIRST_BEAT + 8 * BAR);

export type Track = {
  play(): Promise<void>;
  /**
   * Called from a tap that will start the story a moment later (after a request): lets
   * the browser play this audio from code later, without making a sound now.
   */
  unlock(): void;
  /** True while playing but the audio is still downloading, so the story's clock waits. */
  buffering(): boolean;
  /**
   * True once the whole song is downloaded (or there's no audio to wait for). Until then,
   * other downloads would compete with it on a slow connection.
   */
  loaded(): boolean;
  pause(): void;
  seek(seconds: number): void;
  /** Seconds into the timeline. */
  time(): number;
  readonly playing: boolean;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  /** Plays a sound effect over the music, unless muted or paused. */
  cue(cue: Cue): void;
  /** 0 to 1: the low end's energy right now, for light that pulses with the kick. */
  level(): number;
  destroy(): void;
};

export function createTrack(): Track {
  const audio = typeof Audio === "undefined" ? undefined : new Audio(TRACK_SRC);
  let ctx: AudioContext | undefined;
  let analyser: AnalyserNode | undefined;
  let bins: Uint8Array<ArrayBuffer> | undefined;
  let wired = false;
  let failed = !audio;
  // The browser refused to start audio this time (no tap behind it). Unlike `failed`, the
  // next play() tries the audio again; until then the silent clock keeps time.
  let blocked = false;
  let playing = false;
  let muted = false;
  // The silent clock, used when the audio can't play.
  let base = 0;
  let startedAt = 0;
  // How many times the audio has looped back to the drop.
  let loops = 0;

  if (audio) {
    audio.preload = "auto";
    audio.crossOrigin = "anonymous";
    audio.addEventListener("error", () => (failed = true));
    // A backstop for when no frame reads the time (a hidden tab): keep looping.
    audio.addEventListener("timeupdate", () => wrap());
  }

  /** At the loop's end, jump back twenty bars and count the loop. */
  function wrap() {
    if (audio && !failed && audio.currentTime >= LOOP_END) {
      audio.currentTime -= LOOP_LENGTH;
      loops += 1;
    }
  }

  const now = () => performance.now() / 1000;
  const silentTime = () => (playing ? base + now() - startedAt : base);

  /** The audio context, made on first use; sound effects need it even when the music fails. */
  function context() {
    if (!ctx && typeof AudioContext !== "undefined") {
      try {
        ctx = new AudioContext();
      } catch {
        /* No Web Audio: no effects, and no analyser. */
      }
    }
    return ctx;
  }
  const sounds = createSounds(() => ctx);

  function connect() {
    const ctx = context();
    if (!audio || !ctx || wired) return;
    wired = true;
    try {
      const source = ctx.createMediaElementSource(audio);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;
      bins = new Uint8Array(analyser.frequencyBinCount);
      source.connect(analyser).connect(ctx.destination);
    } catch {
      analyser = undefined;
    }
  }

  return {
    async play() {
      const at = this.time();
      playing = true;
      base = at;
      startedAt = now();
      // The effects play from the context even when the music can't.
      void context()?.resume().catch(() => {});
      if (failed || !audio) return;
      if (blocked) {
        // Pick the music up where the silent clock got to.
        blocked = false;
        this.seek(at);
      }
      connect();
      // Start the audio first, still inside the tap: awaiting anything before play() can
      // lose the tap, and Safari then refuses to play.
      const started = audio.play();
      const resumed = ctx?.resume().catch(() => {});
      try {
        await started;
        await resumed;
      } catch (error) {
        // A pause during buffering aborts play(); that's not a failure, the next play() retries.
        if (error instanceof DOMException && error.name === "AbortError" && !audio.error) return;
        base = at;
        startedAt = now();
        // No tap behind this play: keep time silently and try the audio on the next one.
        if (error instanceof DOMException && error.name === "NotAllowedError") blocked = true;
        // Decoding or network failed for good: the silent clock carries the story.
        else failed = true;
      }
    },
    unlock() {
      void context()?.resume().catch(() => {});
      if (!audio || failed || playing) return;
      connect();
      // Starting and stopping inside the tap is what unlocks the element (iOS included).
      const started = audio.play();
      audio.pause();
      started.catch(() => {});
    },
    buffering() {
      // HAVE_FUTURE_DATA: enough to move forward. Below it the music, and so the story, waits.
      return playing && !!audio && !failed && !blocked && audio.readyState < 3;
    },
    loaded() {
      if (!audio || failed || blocked) return true;
      const { buffered, duration } = audio;
      if (!buffered.length || !Number.isFinite(duration)) return false;
      return buffered.end(buffered.length - 1) >= duration - 0.5;
    },
    pause() {
      base = this.time();
      playing = false;
      audio?.pause();
    },
    seek(seconds) {
      base = Math.max(0, seconds);
      startedAt = now();
      loops = base < LOOP_END ? 0 : Math.floor((base - LOOP_END) / LOOP_LENGTH) + 1;
      if (audio && !failed && !blocked) audio.currentTime = base - loops * LOOP_LENGTH;
    },
    time() {
      if (!audio || failed || blocked) return silentTime();
      wrap();
      return audio.currentTime + loops * LOOP_LENGTH;
    },
    get playing() {
      return playing;
    },
    get muted() {
      return muted;
    },
    setMuted(next) {
      muted = next;
      if (audio) audio.muted = next;
    },
    cue(cue) {
      if (!playing || muted) return;
      try {
        sounds.play(cue);
      } catch {
        /* An effect that can't play never stops the story. */
      }
    },
    level() {
      if (!playing) return 0;
      if (analyser && bins && !muted && !failed && !blocked) {
        analyser.getByteFrequencyData(bins);
        // The kick lives in the first few bins (under ~250 Hz).
        let sum = 0;
        for (let i = 1; i < 6; i++) sum += bins[i];
        return Math.max(0, Math.min(1, (sum / 5 - 120) / 120));
      }
      // No analyser: pulse on the beat grid, harder after the drop.
      const t = this.time();
      const phase = (((t - FIRST_BEAT) % BEAT) + BEAT) % BEAT;
      return (1 - phase / BEAT) ** 4 * (t >= DROP ? 0.9 : 0.35);
    },
    destroy() {
      playing = false;
      audio?.pause();
      if (audio) audio.src = "";
      void ctx?.close();
    },
  };
}
