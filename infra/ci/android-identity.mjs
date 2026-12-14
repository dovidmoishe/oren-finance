import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const app = JSON.parse(readFileSync(new URL('../../mobile/app.json', import.meta.url), 'utf8'));
const packageName = app.expo.android.package;
const path = '/.well-known/assetlinks.json';
const local = new URL('../../app/public' + path, import.meta.url);
const remote = new URL(path, 'https://oren.finance');

// Accept output only from a successful apksigner verify, never a supplied fingerprint.
export function statement(badging, certificates) {
  if (!badging.startsWith(`package: name='${packageName}' `)) throw new Error('Unexpected Android package');
  if (/^application-debuggable\b/m.test(badging) || /CN\s*=\s*Android Debug/i.test(certificates)) {
    throw new Error('Refusing a debug APK or Android debug certificate');
  }
  const signers = [...certificates.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f\d]{64})$/gim)];
  if (signers.length !== 1) throw new Error('Expected exactly one verified signing certificate');
  const fingerprint = signers[0][1].toUpperCase().match(/../g).join(':');
  return {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: [fingerprint] },
  };
}

export function checkAssociation(links, expected) {
  if (!Array.isArray(links)) throw new Error('Expected an array of Digital Asset Links');
  const matches = links.filter((link) => link?.target?.package_name === packageName);
  if (!isDeepStrictEqual(matches, [expected])) throw new Error('Oren association does not match the signed APK');
}

export async function publishedLinks(response) {
  if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error(`Expected HTTP 200 application/json from ${remote}, received ${response.status}`);
  }
  return response.json();
}

async function main([apk, mode = '--check', ...extra]) {
  if (!apk || extra.length || !['--check', '--init', '--live'].includes(mode)) {
    throw new Error('Usage: node infra/ci/android-identity.mjs app.apk [--check|--init|--live]');
  }
  const tools = process.env.ANDROID_BUILD_TOOLS ?? '';
  const run = (tool, ...args) => execFileSync(join(tools, tool), [...args, resolve(apk)], { encoding: 'utf8' });
  const expected = statement(run('aapt', 'dump', 'badging'), run('apksigner', 'verify', '--print-certs'));
  if (mode === '--init') {
    // Never replace an existing relationship or silently rotate a release key.
    writeFileSync(local, JSON.stringify([expected], null, 2) + '\n', { flag: 'wx' });
  }
  checkAssociation(JSON.parse(readFileSync(local, 'utf8')), expected);
  if (mode === '--live') {
    const response = await fetch(remote, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    checkAssociation(await publishedLinks(response), expected);
  }
  console.log(`${packageName} matches ${mode === '--live' ? remote : fileURLToPath(local)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
