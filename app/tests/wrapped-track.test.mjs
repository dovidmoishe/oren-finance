import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

/** A stand-in <audio>: play() resolves or rejects as the test says, like a browser would. */
class FakeAudio {
  static next = [];
  constructor() {
    this.currentTime = 0;
    this.readyState = 4;
    this.paused = true;
    this.error = null;
    this.plays = 0;
    this.duration = NaN;
    this.buffered = { length: 0, end: () => 0 };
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

function loadTrack() {
  const code = ts.transpileModule(readFileSync(new URL("../components/wrapped/track.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const audios = [];
  class Audio extends FakeAudio {
    constructor(src) {
      super(src);
      audios.push(this);
    }
  }
  // The effects only make sound in a browser; a stand-in keeps the music's tests on the music.
  const require = (name) => (name === "./sounds" ? { createSounds: () => ({ play() {} }) } : undefined);
  vm.runInNewContext(code, { exports, require, Audio, DOMException, Promise, Math, performance, AudioContext: undefined });
  return { createTrack: exports.createTrack, audios };
}

test("a refused play keeps time silently and the next tap brings the music back", async () => {
  const { createTrack, audios } = loadTrack();
  const track = createTrack();
  FakeAudio.next = ["NotAllowedError"];
  await track.play();
  assert.equal(track.playing, true);
  assert.equal(track.buffering(), false, "the silent clock isn't waiting on audio");

  track.pause();
  FakeAudio.next = ["ok"];
  await track.play();
  assert.equal(audios[0].plays, 2, "the second tap tried the audio again");
  assert.equal(audios[0].paused, false, "and the music is playing");
});

test("a pause while buffering is not a failure", async () => {
  const { createTrack, audios } = loadTrack();
  const track = createTrack();
  FakeAudio.next = ["AbortError"];
  await track.play();
  track.pause();
  FakeAudio.next = ["ok"];
  await track.play();
  assert.equal(audios[0].paused, false);
});

test("buffering is reported only while playing without enough audio", async () => {
  const { createTrack, audios } = loadTrack();
  const track = createTrack();
  audios[0].readyState = 1;
  assert.equal(track.buffering(), false, "not playing yet");
  FakeAudio.next = ["ok"];
  await track.play();
  assert.equal(track.buffering(), true);
  audios[0].readyState = 4;
  assert.equal(track.buffering(), false);
});

test("unlock starts and stops the audio inside the tap without playing", () => {
  const { createTrack, audios } = loadTrack();
  const track = createTrack();
  FakeAudio.next = ["ok"];
  track.unlock();
  assert.equal(audios[0].plays, 1);
  assert.equal(audios[0].paused, true);
  assert.equal(track.playing, false);
});

test("loaded waits for the whole song, so other downloads don't starve it", () => {
  const { createTrack, audios } = loadTrack();
  const track = createTrack();
  assert.equal(track.loaded(), false, "nothing downloaded yet");
  audios[0].duration = 60;
  audios[0].buffered = { length: 1, end: () => 20 };
  assert.equal(track.loaded(), false, "a third of the song");
  audios[0].buffered = { length: 1, end: () => 60 };
  assert.equal(track.loaded(), true);
});
