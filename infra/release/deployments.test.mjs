import test from 'node:test';
import assert from 'node:assert/strict';
import {PRODUCTION_TASK, recordProductionDeployment} from './deployments.mjs';

function fixture() {
  const calls = [];
  const github = {rest: {repos: {
    createDeployment: async body => { calls.push(['deployment', body]); return {data: {id: 5}}; },
    createDeploymentStatus: async body => { calls.push(['status', body]); return {data: {}}; },
  }}};
  const context = {repo: {owner: 'o', repo: 'r'}, runId: 9, serverUrl: 'https://github.com', payload: {}};
  const env = {IMAGE_TAG: 'a'.repeat(40), API_DIGEST: `sha256:${'b'.repeat(64)}`, APP_DIGEST: `sha256:${'c'.repeat(64)}`};
  return {github, context, env, calls};
}

test('records the verified images in the format preview image reuse reads', async () => {
  const f = fixture();
  await recordProductionDeployment(f);
  const [[, deployment], [, status]] = f.calls;
  assert.equal(deployment.task, PRODUCTION_TASK);
  assert.equal(deployment.ref, f.env.IMAGE_TAG);
  assert.deepEqual(deployment.required_contexts, []);
  assert.equal(status.description, `api ${f.env.API_DIGEST}`);
  assert.ok(status.description.length <= 140);
});

test('an unresolved digest records nothing', async () => {
  const f = fixture();
  f.env.APP_DIGEST = 'unresolved';
  await assert.rejects(recordProductionDeployment(f), /Invalid APP_DIGEST/);
  assert.equal(f.calls.length, 0);
});
