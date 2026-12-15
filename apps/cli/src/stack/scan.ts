import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

/** One thing a repo uses: a package, a container image, a Terraform provider or a tool. */
export interface Signal {
  kind: 'npm' | 'pypi' | 'go' | 'cargo' | 'gem' | 'image' | 'terraform' | 'tool';
  name: string;
  file: string;
}

const SKIP = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.turbo', 'target', 'vendor', 'venv', '.venv',
  '__pycache__', 'coverage', '.cache', '.expo', 'Pods', '.terraform', '.worktrees',
]);
const MAX_FILES = 20_000;
const MAX_DEPTH = 6;

/** Walks a repo and lists what it's built with. Reads manifests only, never source files. */
export function scanRepo(root: string): Signal[] {
  const signals: Signal[] = [];
  let seen = 0;
  const add = (kind: Signal['kind'], name: string, file: string) => {
    const clean = name.trim();
    if (clean) signals.push({ kind, name: kind === 'pypi' ? clean.toLowerCase().replace(/_/g, '-') : clean, file: relative(root, file) || basename(file) });
  };

  const walk = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH || seen > MAX_FILES) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      seen += 1;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.github') {
          if (safeList(join(path, 'workflows')).some((f) => /\.ya?ml$/.test(f))) add('tool', 'GitHub Actions', join(path, 'workflows'));
          continue;
        }
        if (entry.name.endsWith('.xcodeproj')) add('tool', 'Xcode', path);
        if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) walk(path, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      readManifest(entry.name, path, add);
    }
  };
  walk(root, 0);
  return signals;
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function read(path: string): string {
  try {
    return statSync(path).size > 2_000_000 ? '' : readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function readManifest(name: string, path: string, add: (kind: Signal['kind'], name: string, file: string) => void) {
  if (name === 'package.json') {
    try {
      const pkg = JSON.parse(read(path)) as Record<string, Record<string, string> | undefined>;
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const dep of Object.keys(pkg[field] ?? {})) add('npm', dep, path);
      }
    } catch {}
    return;
  }
  if (/^requirements.*\.txt$/.test(name)) {
    for (const line of read(path).split('\n')) {
      const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line);
      if (match && !line.trim().startsWith('-')) add('pypi', match[1], path);
    }
    return;
  }
  if (name === 'pyproject.toml' || name === 'Pipfile') {
    const text = read(path);
    for (const match of text.matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=~!;]|["'])/g)) add('pypi', match[1], path);
    for (const match of text.matchAll(/^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*["{]/gm)) add('pypi', match[1], path);
    return;
  }
  if (name === 'go.mod') {
    add('tool', 'Go', path);
    for (const match of read(path).matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+v/gm)) add('go', match[1], path);
    return;
  }
  if (name === 'Cargo.toml') {
    for (const match of read(path).matchAll(/^([A-Za-z0-9_-]+)\s*=/gm)) add('cargo', match[1], path);
    if (/anchor-lang/.test(read(path))) add('tool', 'Anchor', path);
    return;
  }
  if (name === 'Gemfile') {
    for (const match of read(path).matchAll(/^\s*gem\s+["']([^"']+)/gm)) add('gem', match[1], path);
    return;
  }
  if (/^Dockerfile/.test(name) || /\.Dockerfile$/.test(name)) {
    add('tool', 'Docker', path);
    for (const match of read(path).matchAll(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/gim)) add('image', match[1], path);
    return;
  }
  if (/^(docker-)?compose.*\.ya?ml$/.test(name)) {
    add('tool', 'Docker', path);
    for (const match of read(path).matchAll(/^\s*image:\s*["']?([^\s"']+)/gm)) add('image', match[1], path);
    return;
  }
  if (name.endsWith('.tf')) {
    add('tool', 'Terraform', path);
    const text = read(path);
    for (const match of text.matchAll(/provider\s+"([a-z0-9-]+)"/g)) add('terraform', match[1], path);
    for (const match of text.matchAll(/source\s*=\s*"(?:[\w.-]+\/)?(?:hashicorp|[\w-]+)\/([a-z0-9-]+)"/g)) add('terraform', match[1], path);
    return;
  }
  const tools: Record<string, string> = {
    'wrangler.toml': 'Cloudflare Workers',
    'wrangler.jsonc': 'Cloudflare Workers',
    'wrangler.json': 'Cloudflare Workers',
    'firebase.json': 'Firebase',
    'vercel.json': 'Vercel',
    'Package.swift': 'Swift',
    'pubspec.yaml': 'Flutter',
    'pom.xml': 'Java',
    'build.gradle': 'Java',
    'build.gradle.kts': 'Java',
    'serverless.yml': 'Serverless on AWS',
    '.gitlab-ci.yml': 'GitLab CI',
    'bitbucket-pipelines.yml': 'Bitbucket Pipelines',
    'Anchor.toml': 'Anchor',
  };
  if (name === 'AndroidManifest.xml') add('tool', 'Android', path);
  else if (tools[name] === 'Java' && /(^|[\\/])android[\\/]/.test(path)) add('tool', 'Android', path);
  else if (tools[name]) add('tool', tools[name], path);
  if (name.endsWith('.csproj') || name.endsWith('.sln')) add('tool', '.NET', path);
  if (name.endsWith('.cu')) add('tool', 'CUDA', path);
  if (name === 'playbook.yml' || name === 'ansible.cfg') add('tool', 'Ansible', path);
}
