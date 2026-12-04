import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load() {
  const code = ts.transpileModule(readFileSync(new URL("../lib/render-queue.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, Promise, Error });
  return exports;
}

const { renderQueue, RenderBusyError } = load();

/** A job that finishes when told to, recording how many ran at once. */
function gate(stats) {
  let open;
  const done = new Promise((resolve) => (open = resolve));
  return {
    open,
    work: async () => {
      stats.now += 1;
      stats.peak = Math.max(stats.peak, stats.now);
      await done;
      stats.now -= 1;
      return "ok";
    },
  };
}

test("runs at most `slots` at once, queues the next, refuses past the queue", async () => {
  const queued = renderQueue({ slots: 2, waiting: 2 });
  const stats = { now: 0, peak: 0 };
  const gates = Array.from({ length: 4 }, () => gate(stats));
  const jobs = gates.map((g) => queued(g.work));
  await assert.rejects(queued(async () => "late"), (error) => error instanceof RenderBusyError);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(stats.now, 2);
  for (const g of gates) g.open();
  assert.deepEqual(await Promise.all(jobs), ["ok", "ok", "ok", "ok"]);
  assert.equal(stats.peak, 2);
  // Every slot came back: a fresh burst runs again.
  assert.equal(await queued(async () => "again"), "again");
});

test("a failed render frees its slot", async () => {
  const queued = renderQueue({ slots: 1, waiting: 0 });
  await assert.rejects(queued(async () => {
    throw new Error("boom");
  }), /boom/);
  assert.equal(await queued(async () => "next"), "next");
});
