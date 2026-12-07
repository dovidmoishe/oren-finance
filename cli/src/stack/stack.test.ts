import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cardSvg, postUrl } from './card.ts';
import { scanRepo } from './scan.ts';
import { matchCompanies, readStack } from './stack.ts';

function repo(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'oren-stack-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

const ROOT = repo({
  'package.json': JSON.stringify({ dependencies: { react: '19', next: '16', '@aws-sdk/client-s3': '3' }, devDependencies: { typescript: '5' } }),
  'services/ml/requirements.txt': 'torch==2.5\nnvidia-cudnn-cu12\n# comment\n-r base.txt\n',
  'infra/main.tf': 'provider "aws" {}\nterraform { required_providers { cloudflare = { source = "cloudflare/cloudflare" } } }',
  'Dockerfile': 'FROM --platform=linux/amd64 nvcr.io/nvidia/pytorch:24.01\n',
  '.github/workflows/ci.yml': 'on: push',
  'node_modules/stripe/package.json': JSON.stringify({ dependencies: { stripe: '1' } }),
  'android/app/build.gradle': '',
});

test('scan reads manifests and skips node_modules', () => {
  const names = scanRepo(ROOT).map((s) => `${s.kind}:${s.name}`);
  for (const expected of ['npm:react', 'pypi:torch', 'terraform:aws', 'terraform:cloudflare', 'image:nvcr.io/nvidia/pytorch:24.01', 'tool:GitHub Actions', 'tool:Terraform', 'tool:Android']) {
    assert.ok(names.includes(expected), expected);
  }
  assert.ok(!names.includes('npm:stripe'));
  assert.ok(!names.includes('pypi:-r'));
});

test('companies come from what the repo uses', () => {
  const found = Object.fromEntries(matchCompanies(scanRepo(ROOT)).map((c) => [c.name, c.evidence]));
  assert.deepEqual(found.Meta, ['react', 'torch']);
  assert.deepEqual(found.Amazon.sort(), ['@aws-sdk/client-s3', 'aws']);
  assert.ok(found.NVIDIA.includes('nvidia-cudnn-cu12'));
  assert.ok(found.Microsoft.includes('GitHub Actions'));
  assert.ok(found.Alphabet.includes('Android'));
  assert.deepEqual(found.IBM, ['Terraform']);
  assert.deepEqual(found.Vercel, ['next']);
});

test('only stocks Oren trades are shown as stocks', async () => {
  const stack = await readStack(ROOT, {
    search: async (q) => (q === 'IBM' ? [] : [{ id: q.toLowerCase(), ticker: q, name: q, price: 1 }]),
  });
  assert.ok(stack.stocks.every((s) => s.assetId));
  assert.ok(stack.others.some((o) => o.name === 'IBM'));
  assert.ok(stack.others.some((o) => o.name === 'Vercel'));
  const svg = cardSvg(stack);
  assert.match(svg, /My codebase/);
  assert.match(svg, /npx oren-finance stack/);
  assert.match(decodeURIComponent(postUrl(stack)), /My codebase runs on \$/);
  assert.doesNotMatch(decodeURIComponent(postUrl(stack)), /return|profit|gain/i);
});
