import {
  AGENT_MODEL_IDS,
  messageWeight,
  outputTokensWithin,
  buildCatalog,
  resolveAuthorModel,
  type CatalogConfig,
} from './catalog';

const base: CatalogConfig = {
  models: ['fast'],
  gateway: 'openai',
  fastModel: 'gpt-5-mini',
  hasOpenAIKey: true,
  hasCencoriKey: false,
};

const enabledIds = (config: CatalogConfig) =>
  buildCatalog(config)
    .entries.filter((entry) => entry.enabled)
    .map((entry) => entry.id);

describe('chat model catalog', () => {
  it('equals the old chat with no new env: fast only, on OpenAI', () => {
    const catalog = buildCatalog(base);
    expect(catalog.gateway).toBe('openai');
    expect(catalog.defaultId).toBe('fast');
    expect(catalog.entries.filter((entry) => entry.enabled)).toEqual([
      expect.objectContaining({
        id: 'fast',
        gatewayModel: 'gpt-5-mini',
        provider: 'openai',
        weight: 1,
        canAuthor: false,
      }),
    ]);
  });

  it('follows OPENAI_MODEL for fast', () => {
    const fast = buildCatalog({ ...base, fastModel: 'gpt-5-nano' }).entries[0];
    expect(fast.gatewayModel).toBe('gpt-5-nano');
  });

  it('offers every unblocked model through Cencori, in catalog order', () => {
    const all = {
      ...base,
      models: [...AGENT_MODEL_IDS].reverse(),
      gateway: 'cencori' as const,
      hasCencoriKey: true,
    };
    const catalog = buildCatalog(all);
    expect(catalog.gateway).toBe('cencori');
    expect(enabledIds(all)).toEqual(
      AGENT_MODEL_IDS.filter((id) => !id.startsWith('gemini-')),
    );
    const defaults = { ...all, models: [] };
    expect(enabledIds(defaults)).toEqual(enabledIds(all));
    expect(enabledIds({ ...defaults, hasCencoriKey: false })).toEqual(['fast']);
    expect(enabledIds({ ...all, models: ['fast'] })).toEqual(['fast']);
    // Listed but blocked: reported so the server can say why at boot.
    expect(catalog.blocked.map((item) => item.id)).toEqual([
      'gemini-hydrogen',
      'gemini-neon',
    ]);
  });

  it('weighs messages by price, keeping fast at one message', () => {
    const weights = Object.fromEntries(
      buildCatalog({ ...base, models: [...AGENT_MODEL_IDS] }).entries.map(
        (entry) => [entry.id, entry.weight],
      ),
    );
    // The weights chat shipped with before prices drove them.
    expect(weights).toMatchObject({
      fast: 1,
      'gpt-5.5': 6,
      'claude-sonnet': 3,
      'claude-opus': 6,
    });
    expect(messageWeight({ inputPerMTok: 0.01, outputPerMTok: 0.01 })).toBe(1);
    expect(weights['claude-fable']).toBeGreaterThan(weights['claude-opus']);
  });

  it('drops Claude, Gemini and Grok without a Cencori key, and falls back to OpenAI', () => {
    const config = {
      ...base,
      models: [
        'fast',
        'gpt-5.5',
        'claude-opus',
        'gemini-neon',
        'grok',
      ] as const,
      gateway: 'cencori' as const,
    };
    expect(buildCatalog(config).gateway).toBe('openai');
    expect(enabledIds(config)).toEqual(['fast', 'gpt-5.5']);
  });

  it('keeps Claude off when the gateway is OpenAI even with a Cencori key', () => {
    expect(
      enabledIds({
        ...base,
        models: ['claude-opus', 'fast'],
        hasCencoriKey: true,
      }),
    ).toEqual(['fast']);
  });

  it('defaults to the first enabled model when fast is not listed', () => {
    const catalog = buildCatalog({
      ...base,
      models: ['claude-opus', 'gpt-5.5'],
      gateway: 'cencori',
      hasCencoriKey: true,
    });
    expect(catalog.defaultId).toBe('gpt-5.5');
  });

  it('keeps fast listed with no keys at all, so chat fails as it did before', () => {
    const catalog = buildCatalog({ ...base, hasOpenAIKey: false });
    expect(catalog.gateway).toBeNull();
    expect(enabledIds({ ...base, hasOpenAIKey: false })).toEqual(['fast']);
  });

  it('never enables a model that is not listed, falling back to fast', () => {
    expect(
      enabledIds({ ...base, models: ['claude-opus'], gateway: 'openai' }),
    ).toEqual(['fast']);
  });
});

describe('resolveAuthorModel', () => {
  it('uses the chat model when it can author, else GPT-5.5', () => {
    expect(resolveAuthorModel('claude-opus')).toBe('claude-opus-5-5');
    expect(resolveAuthorModel('gpt-5.5')).toBe('gpt-5.5');
    expect(resolveAuthorModel('gpt-6-sol')).toBe('gpt-6.1-sol');
    // Can author, but blocked: its tool loop would fail on Cencori.
    expect(resolveAuthorModel('gemini-hydrogen')).toBe('gpt-5.5');
    expect(resolveAuthorModel('claude-sonnet')).toBe('gpt-5.5');
    expect(resolveAuthorModel('grok')).toBe('gpt-5.5');
    expect(resolveAuthorModel('fast')).toBe('gpt-5.5');
    expect(resolveAuthorModel()).toBe('gpt-5.5');
    expect(resolveAuthorModel(null)).toBe('gpt-5.5');
  });

  it('never passes a raw model name through', () => {
    expect(resolveAuthorModel('claude-opus-5-5')).toBe('gpt-5.5');
    expect(resolveAuthorModel('o3-pro')).toBe('gpt-5.5');
  });

  it('prices every model, so the per-message cap holds on any gateway', () => {
    const { entries } = buildCatalog({
      models: [...AGENT_MODEL_IDS],
      gateway: 'cencori',
      fastModel: 'gpt-5-mini',
      hasOpenAIKey: true,
      hasCencoriKey: true,
    });
    for (const e of entries) {
      expect(e.prices.inputPerMTok).toBeGreaterThan(0);
      expect(e.prices.outputPerMTok).toBeGreaterThan(0);
    }
    // $1 left on gpt-5.5 buys about 66k output tokens, capped at 16k; a cent buys 666.
    const gpt = { inputPerMTok: 5, outputPerMTok: 15 };
    expect(outputTokensWithin(1, gpt)).toBe(16_000);
    expect(outputTokensWithin(0.01, gpt)).toBe(666);
    expect(outputTokensWithin(0, gpt)).toBe(256);
  });
});
