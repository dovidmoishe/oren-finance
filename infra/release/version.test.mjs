import test from 'node:test';
import assert from 'node:assert/strict';
import {latestVersionTag, nextVersion} from './version.mjs';

test('the latest tag compares numbers, not text, and ignores deploy tags', () => {
  // Text order would pick v0.1.9 over v0.1.10.
  assert.equal(latestVersionTag(['v0.1.9', 'v0.1.10', 'prod-20261217-50134434652', 'v1.2', 'android-1']), 'v0.1.10');
  assert.equal(latestVersionTag(['prod-20261217-1', 'android-1']), null);
});

test('bumps reset the lower parts and the first release is 0.1.0', () => {
  assert.equal(nextVersion(null, 'major'), '0.1.0');
  assert.equal(nextVersion('v0.1.9', 'patch'), '0.1.10');
  assert.equal(nextVersion('v0.1.9', 'minor'), '0.2.0');
  assert.equal(nextVersion('v0.2.3', 'major'), '1.0.0');
  assert.throws(() => nextVersion('v0.1.0', 'huge'), /Unknown version bump/);
});
