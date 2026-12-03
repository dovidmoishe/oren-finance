import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";

function loadViz() {
  const code = ts.transpileModule(readFileSync(new URL("../lib/wrapped-viz.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  // The icons only matter to React; stand-ins are enough here.
  const require = (name) => (name === "lucide-react" ? new Proxy({}, { get: (_, key) => key }) : undefined);
  vm.runInNewContext(code, { exports, require, Math, Array, Number, String });
  return exports;
}

const { galaxy, crowd, feeDots, monthBars, gridColumns } = loadViz();

test("the galaxy draws one dot per trade, buys in their real share", () => {
  const { dots, perDot } = galaxy({ trades: 214, buys: 131 }, "abc");
  assert.equal(perDot, 1);
  assert.equal(dots.length, 214);
  assert.equal(dots.filter((dot) => dot.buy).length, 131);
  assert.ok(dots.every((dot) => Math.hypot(dot.x, dot.y) <= 0.97));
  assert.deepEqual(galaxy({ trades: 214, buys: 131 }, "abc").dots, dots, "same wallet, same picture");
});

test("past 600 trades each dot stands for several", () => {
  const { dots, perDot } = galaxy({ trades: 5000, buys: 2500 }, "x");
  assert.equal(perDot, 9);
  assert.ok(dots.length <= 600);
});

test("the crowd lights the top X% and rings the last of them", () => {
  const people = crowd(12);
  assert.equal(people.filter((person) => person.lit).length, 12);
  assert.equal(people.findIndex((person) => person.me), 11);
  assert.equal(crowd(0).filter((person) => person.lit).length, 1);
});

test("fee dots put the failed ones last", () => {
  const { dots, perDot } = feeDots({ sol: 0.1, transactions: 40, failed: 5 });
  assert.equal(perDot, 1);
  assert.equal(dots.length, 40);
  assert.deepEqual(dots.slice(-5).map((dot) => dot.failed), [true, true, true, true, true]);
  assert.equal(dots.filter((dot) => dot.failed).length, 5);
});

test("month bars use the real counts, or just the busiest month on older cards", () => {
  const real = monthBars({ monthly: [0, 2, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0], busiestMonth: { month: 10, trades: 4 } });
  assert.equal(real[9].height, 1);
  assert.ok(real[1].height > 0.5 && real[1].height < 1);
  assert.equal(real[9].lit, true);
  const old = monthBars({ busiestMonth: { month: 3, trades: 7 } });
  assert.equal(old[2].count, 7);
  assert.equal(old.filter((bar) => bar.lit).length, 1);
});

test("grid columns stay roughly square and capped", () => {
  assert.equal(gridColumns(100), 10);
  assert.equal(gridColumns(1000), 20);
});
