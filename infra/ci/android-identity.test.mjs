import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { statement, checkAssociation, publishedLinks } from './android-identity.mjs';

const apk = "package: name='finance.oren.mobile' versionCode='1'";
const signer = (hex) => 'Signer #1 certificate SHA-256 digest: ' + hex.repeat(32);
const cert = signer('af');
const release = statement(apk, cert);

test('only a non-debug Oren APK with one verified signer can initialize the association', () => {
  assert.throws(() => statement(apk.replace('finance.oren.mobile', 'com.other'), cert), /package/);
  assert.throws(() => statement(apk + '\napplication-debuggable', cert), /debug/);
  assert.throws(() => statement(apk, 'Signer #1 certificate DN: CN=Android Debug, O=Android\n' + cert), /debug/);
  assert.throws(() => statement(apk, cert.slice(0, -1)), /exactly one/);
  assert.throws(() => statement(apk, cert + '\n' + cert.replace('#1', '#2')), /exactly one/);
  assert.equal(release.target.sha256_cert_fingerprints[0], Array(32).fill('AF').join(':'));
});

test('rejects missing, stale and extra Oren signers while preserving other site relationships', () => {
  const other = statement(apk, signer('11'));
  for (const links of [[], [other], [release, other], [{ ...release, relation: [] }]]) {
    assert.throws(() => checkAssociation(links, release), /does not match/);
  }
  checkAssociation([{ target: { namespace: 'web' } }, release], release);
});

test('rejects redirects, missing files and HTML even if the body contains the expected JSON', async () => {
  for (const status of [301, 404]) {
    await assert.rejects(publishedLinks(Response.json([release], { status })), /HTTP 200/);
  }
  await assert.rejects(publishedLinks(new Response(JSON.stringify([release]))), /application\/json/);
  assert.deepEqual(await publishedLinks(Response.json([release])), [release]);
});

// Public SHA-256 of the certificate used to sign the first release APK.
// A key change must be deliberate, even when the replacement is a valid certificate.
test('the public site associates the app only with its reviewed release certificate', () => {
  const file = new URL('../../app/public/.well-known/assetlinks.json', import.meta.url);
  const digest = '16815e0cc46cf0de5feb85e8bc0272b2d40a686d68e3dbad5d4a522a1adb90d5';
  const expected = statement(apk, 'Signer #1 certificate SHA-256 digest: ' + digest);
  checkAssociation(JSON.parse(readFileSync(file, 'utf8')), expected);
});
