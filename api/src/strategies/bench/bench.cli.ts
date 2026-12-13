import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { openAICompatibleModel } from '../../agent-loop/openai-compatible';
import {
  cencori,
  CENCORI_BASE_URL,
  fetchCencoriPrices,
} from '../../agent-loop/cencori';
import { loadAppEnv } from '../../config/env.schema';
import {
  digest,
  pilot,
  protocol,
  diagnostic,
  summarize,
  trial,
  type Trial,
} from './trial';
import { verify } from './verify';
import { scenarios, disposeScenarioSandbox } from './scenarios';

async function providers(settings: typeof protocol) {
  const env = loadAppEnv();
  if (!env.CENCORI_API_KEY || env.CENCORI_BASE_URL !== CENCORI_BASE_URL)
    throw new Error('Expected configured Cencori project');
  const prices = await fetchCencoriPrices();
  const create = cencori({
    apiKey: env.CENCORI_API_KEY,
    prices,
    timeoutMs: settings.timeoutMs,
    maxRetries: 0,
    tags: ['oren-bench'],
    stream: false,
  });
  const ids = process.argv.slice(4);
  const panel = process.argv[2] === '--panel';
  const requested = panel ? ids : ['gpt-5.5', 'claude-opus-5-5'];
  if (
    requested.length < 2 ||
    requested.length > 12 ||
    new Set(requested).size !== requested.length
  )
    throw new Error('Select 2–12 distinct models');
  return requested.map((gatewayModel) => {
    const provider = providersById.get(gatewayModel);
    if (!provider || !prices[gatewayModel])
      throw new Error('Model unavailable or unpriced');
    const direct =
      panel &&
      ((provider === 'xai' && env.BENCH_XAI_KEY) ||
        (provider === 'google' && env.BENCH_GOOGLE_KEY));
    const gateway = direct ? provider : 'cencori';
    const model = direct
      ? openAICompatibleModel({
          model: gatewayModel,
          apiKey: direct,
          baseURL:
            provider === 'xai'
              ? 'https://api.x.ai/v1'
              : 'https://generativelanguage.googleapis.com/v1beta/openai',
          stream: false,
          maxRetries: 0,
          timeoutMs: settings.timeoutMs,
          prices:
            provider === 'xai'
              ? { inputPerMTok: 2, outputPerMTok: 6 }
              : prices[gatewayModel],
        })
      : create(gatewayModel);
    return {
      model,
      meta: {
        gateway,
        gatewayModel,
        provider,
        prices:
          direct && provider === 'xai'
            ? { inputPerMTok: 2, outputPerMTok: 6 }
            : prices[gatewayModel],
      },
    };
  });
}
const providersById = new Map([
  ['gpt-5.5', 'openai'],
  ['gpt-6.1-sol', 'openai'],
  ['gpt-6-luna', 'openai'],
  ['claude-haiku-5-5', 'anthropic'],
  ['gemini-4-argon', 'google'],
  ['gemini-4-hydrogen', 'google'],
  ['gemini-3.8-flash', 'google'],
  ['gemini-3.5-flash-lite', 'google'],
  ['gpt-6-astra', 'openai'],
  ['gpt-6.3-astra', 'openai'],
  ['claude-opus-5-5', 'anthropic'],
  ['claude-sonnet-5-5', 'anthropic'],
  ['claude-fable-5-1', 'anthropic'],
  ['claude-fable-5-2', 'anthropic'],
  ['gemini-4-neon', 'google'],
  ['gemini-4-carbon', 'google'],
  ['grok-4.7', 'xai'],
  ['deepseek-v4-pro', 'deepseek'],
  ['qwen3.8-flash', 'qwen'],
]);
const panelSettings = {
  ...protocol,
  version: 'oren-panel-1',
  maxOutputTokens: 3600,
  timeoutMs: 60000,
  maxCostUsd: 0.09,
  selection:
    'First ASCII ID in each suite, five rounds in alternating launch order. Direct endpoints enforce token caps. Cost thresholds checked after return.',
};
function sourceHashes(includePortfolio: boolean) {
  const files = readdirSync(__dirname, {
    recursive: true,
    encoding: 'utf8',
  }).filter(
    (f) =>
      f.endsWith('.ts') &&
      !f.endsWith('.spec.ts') &&
      (includePortfolio || !f.startsWith('portfolios/')),
  );
  return Object.fromEntries(
    [
      ...files,
      '../sandbox.ts',
      '../contract.ts',
      '../limits.ts',
      '../../agent/models/catalog.ts',
      '../../agent-loop/errors.ts',
      ...(includePortfolio
        ? [
            '../builtin.ts',
            '../builtin-reports/market-switch.json',
            '../../common/amount.ts',
            '../../paper/swing.ts',
            '../../../types/paper.ts',
          ]
        : []),
      '../../agent-loop/openai-compatible.ts',
      '../../agent-loop/cencori.ts',
      '../../../pnpm-lock.yaml',
    ]
      .sort()
      .map((f) => [f, digest(readFileSync(join(__dirname, f), 'utf8'))]),
  );
}
async function main() {
  const [mode, path, ...rest] = process.argv.slice(2);
  if (
    ![
      '--panel',
      '--verify-panel',
      '--offline',
      '--models',
      '--verify',
      '--code-budget',
      '--verify-code-budget',
    ].includes(mode) ||
    !path ||
    (mode !== '--panel' && rest.length)
  )
    throw new Error(
      'Expected --offline or --models and a new directory, or --verify and a completed run',
    );
  const dir = resolve(path);

  const save = (name: string, value: unknown) =>
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  const all = await scenarios();
  const codeOnly = mode === '--code-budget' || mode === '--verify-code-budget';
  const settings = mode.endsWith('-panel')
    ? panelSettings
    : codeOnly
      ? diagnostic
      : protocol;
  const selected = pilot(all).filter(
    (s) => !codeOnly || s.id === 'strategy.capped_momentum',
  );
  if (codeOnly && selected.length !== 1)
    throw new Error('Missing budget diagnostic task');
  const sources = sourceHashes(mode === '--offline');
  const portfolio =
    mode === '--offline'
      ? await (await import('./portfolios/index.js')).portfolioBaselines()
      : null;
  if (
    mode === '--verify-panel' ||
    mode === '--verify' ||
    mode === '--verify-code-budget'
  ) {
    const count = verify(dir, selected, sources, settings);
    process.stdout.write('Verified ' + count + ' trials offline.\n');
    return;
  }
  mkdirSync(dir, { mode: 0o700 });
  const models = mode === '--offline' ? [] : await providers(settings);
  const manifest = {
    protocol: settings,
    createdAt: new Date().toISOString(),
    sources,
    portfolioHash: portfolio ? digest(JSON.stringify(portfolio)) : null,
    models: models.map((m) => m.meta),
    tasks: all.map((s) => ({
      id: s.id,
      suite: s.suite,
      promptHash: digest(s.prompt),
      selected: selected.includes(s),
    })),
  };
  const fingerprint = digest(JSON.stringify(manifest));
  save('manifest.json', { fingerprint, manifest });
  if (portfolio) save('portfolios.json', portfolio);
  const rows: Trial[] = [];
  let stopped = false;
  async function runRound(round: number) {
    for (const [i, s] of selected.entries()) {
      if (stopped) return;
      const order = (i + round) % 2 ? models : [...models].reverse();
      const pair = await Promise.all(
        order.map((m) => trial(s, m.model, round, settings)),
      );
      rows.push(...pair);
      for (const row of pair)
        appendFileSync(
          join(dir, 'trials.jsonl'),
          JSON.stringify({ fingerprint, ...row }) + '\n',
          { mode: 0o600 },
        );
      if (
        pair.some(
          (r) =>
            r.error &&
            [
              'auth',
              'budget_exceeded',
              'model_mismatch',
              'over_budget',
              'bad_request',
            ].includes(r.error),
        ) ||
        (rows.slice(-6).length === 6 && rows.slice(-6).every((r) => r.error))
      ) {
        stopped = true;
        save('incomplete-' + round + '.json', {
          fingerprint,
          summary: summarize(rows),
        });
        throw new Error(
          'Provider check failed. Inspect sanitized trial records.',
        );
      }
    }
  }
  if (models.length) {
    for (let start = 1; start <= protocol.attempts; start += 2) {
      await Promise.all([
        runRound(start),
        ...(start < protocol.attempts ? [runRound(start + 1)] : []),
      ]);
    }
  }
  save('results.json', {
    fingerprint,
    mode,
    graderChecks: all.length,
    summary: summarize(rows),
  });
  process.stdout.write('Bench artifacts saved to ' + dir + '\n');
}
void main()
  .finally(disposeScenarioSandbox)
  .catch((error: unknown) => {
    process.stderr.write(
      (error instanceof Error ? error.message : 'Bench failed') + '\n',
    );
    process.exitCode = 1;
  });
