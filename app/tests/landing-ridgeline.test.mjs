import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../components/landing/ridgeline.ts', import.meta.url), 'utf8');
const ridge = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: ridge });
const { RIDGE } = ridge;

test('heights keep the shape of the closes and span 0..1', () => {
  const closes = Array.from({ length: 140 }, (_, i) => 100 + Math.sin(i / 9) * 20 + i * 0.3);
  const heights = ridge.ridgeHeights(closes);
  assert.equal(heights.length, RIDGE.samples);
  assert.ok(heights.every(Number.isFinite));
  assert.equal(Math.min(...heights), 0);
  assert.equal(Math.max(...heights), 1);
  // A falling series ends lower than it starts; the ridge must not flip that.
  const falling = ridge.ridgeHeights(Array.from({ length: 60 }, (_, i) => 220 - i));
  assert.ok(falling[0] > falling.at(-1));
});

test('flat, empty and broken series never produce a fake mountain', () => {
  assert.ok(ridge.ridgeHeights([50, 50, 50, 50]).every((h) => h === 0.5));
  assert.equal(ridge.ridgeHeights([]).length, 0);
  assert.equal(ridge.ridgeHeights([42, Number.NaN]).length, 0);
});

test('the ridge stays in its band, tapers into the hills and rises with presence', () => {
  const heights = ridge.ridgeHeights(Array.from({ length: 100 }, (_, i) => (i % 20) + 10));
  const points = ridge.ridgePoints(heights);
  for (const p of points) {
    assert.ok(p.x >= RIDGE.x0 && p.x <= RIDGE.x1);
    assert.ok(p.y >= RIDGE.base - RIDGE.amp - 3 && p.y <= RIDGE.foot + 3);
  }
  assert.ok(Math.abs(points[0].y - RIDGE.foot) < 0.01, 'the left end sits at the foot');
  assert.ok(Math.abs(points.at(-1).y - RIDGE.foot) < 0.01, 'the right end sits at the foot');
  assert.ok(ridge.ridgePoints(heights, 0).every((p) => Math.abs(p.y - RIDGE.foot) < 0.01), 'zero presence is flat');
  assert.match(ridge.ridgeFillPath(points), /^M[\d.]+ 400L.*Z$/);
});

test('blending moves between two stocks and the period reads in plain dates', () => {
  const a = [0, 0.5, 1];
  const b = [1, 0.5, 0];
  assert.deepEqual(ridge.blendHeights(a, b, 0), a);
  assert.deepEqual(ridge.blendHeights(a, b, 1), b);
  assert.deepEqual(ridge.blendHeights(a, b, 0.5), [0.5, 0.5, 0.5]);
  assert.equal(ridge.ridgePeriod('2026-05-12T00:00:00.000Z', '2026-11-27T00:00:00.000Z'), 'May 12 – Nov 27');
});
