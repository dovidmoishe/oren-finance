// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The effects only make sound in a browser; a stand-in keeps these tests on the music.
vi.mock("@/components/wrapped/sounds", () => ({ createSounds: () => ({ play() {} }) }));

const { createTrack } = await import("@/components/wrapped/track");

/** A stand-in <audio>: play() resolves or rejects as the test says, like a browser would. */
class FakeAudio {
  static next: string[] = [];
  static made: FakeAudio[] = [];
  currentTime = 0;
  readyState = 4;
  paused = true;
  error = null;
  plays = 0;
  duration = NaN;
  buffered: { length: number; end: (index: number) => number } = { length: 0, end: () => 0 };
  constructor() {
    FakeAudio.made.push(this);
  }
  addEventListener() {}
  play() {
    this.plays += 1;
    const outcome = FakeAudio.next.shift() ?? "ok";
    if (outcome === "ok") {
      this.paused = false;
      return Promise.resolve();
    }
    return Promise.reject(new DOMException("refused", outcome));
  }
  pause() {
    this.paused = true;
  }
}

beforeEach(() => {
  FakeAudio.next = [];
  FakeAudio.made = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("AudioContext", undefined);
});
afterEach(() => vi.unstubAllGlobals());

const audio = () => FakeAudio.made[0];

describe("Wrapped track", () => {
  it("keeps time silently after a refused play, and the next tap brings the music back", async () => {
    const track = createTrack();
    FakeAudio.next = ["NotAllowedError"];
    await track.play();
    expect(track.playing).toBe(true);
    expect(track.buffering()).toBe(false);

    track.pause();
    FakeAudio.next = ["ok"];
    await track.play();
    expect(audio().plays).toBe(2);
    expect(audio().paused).toBe(false);
  });

  it("does not treat a pause while buffering as a failure", async () => {
    const track = createTrack();
    FakeAudio.next = ["AbortError"];
    await track.play();
    track.pause();
    FakeAudio.next = ["ok"];
    await track.play();
    expect(audio().paused).toBe(false);
  });

  it("reports buffering only while playing without enough audio", async () => {
    const track = createTrack();
    audio().readyState = 1;
    expect(track.buffering()).toBe(false);
    FakeAudio.next = ["ok"];
    await track.play();
    expect(track.buffering()).toBe(true);
    audio().readyState = 4;
    expect(track.buffering()).toBe(false);
  });

  it("unlocks by starting and stopping the audio inside the tap without playing", () => {
    const track = createTrack();
    FakeAudio.next = ["ok"];
    track.unlock();
    expect(audio().plays).toBe(1);
    expect(audio().paused).toBe(true);
    expect(track.playing).toBe(false);
  });

  it("waits for the whole song before reporting loaded", () => {
    const track = createTrack();
    expect(track.loaded()).toBe(false);
    audio().duration = 60;
    audio().buffered = { length: 1, end: () => 20 };
    expect(track.loaded()).toBe(false);
    audio().buffered = { length: 1, end: () => 60 };
    expect(track.loaded()).toBe(true);
  });
});
