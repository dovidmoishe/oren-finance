import { Logger } from '@nestjs/common';
import { DEVELOPMENT_CLIENT_LIMIT_SECRET } from './env/abuse.env';
import { migrateJupiterUrl, validateEnv } from './env.schema';

const strategyKey = Buffer.alloc(32, 7).toString('base64');
const strategyKeys = `k1:${strategyKey}`;

const required = {
  POSTGRES_URL: 'postgres://test',
  TOKENS_API_KEY: 'tokens-test',
  ALCHEMY_API_KEY: 'alchemy-test',
};

describe('validateEnv — Jupiter', () => {
  it('keeps gas sponsorship opt-in and requires a mainnet simulation configuration', () => {
    const defaults = validateEnv(required);
    expect(defaults.PRIVY_REVIEWED_GAS_SPONSORSHIP).toBe(false);
    expect(defaults.PRIVY_MCP_GAS_SPONSORSHIP).toBe(false);
    const config = {
      ...required,
      PRIVY_APP_ID: 'app',
      PRIVY_APP_SECRET: 'secret',
      PRIVY_REVIEWED_GAS_SPONSORSHIP: 'true',
      PRIVY_GAS_SIMULATION_PAYER: '11111111111111111111111111111111',
    };
    expect(validateEnv(config).PRIVY_REVIEWED_GAS_SPONSORSHIP).toBe(true);
    expect(() =>
      validateEnv({ ...config, PRIVY_GAS_SIMULATION_PAYER: '' }),
    ).toThrow('SIMULATION_PAYER');
    expect(() => validateEnv({ ...config, SOLANA_NETWORK: 'devnet' })).toThrow(
      'mainnet',
    );
    expect(() =>
      validateEnv({
        ...config,
        DEPLOYMENT_ENV: 'preview',
        PREVIEW_PR_NUMBER: '123',
      }),
    ).toThrow();
  });
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('rejects the public development key on preview stacks', () => {
    const preview = {
      ...required,
      DEPLOYMENT_ENV: 'preview',
      PREVIEW_PR_NUMBER: '21',
      COMMIT_SHA: 'a'.repeat(40),
    };
    expect(() => validateEnv(preview)).toThrow(/STRATEGY_DATA_KEYS/);
    const key = validateEnv(required).STRATEGY_KEYRING.active.key;
    expect(() =>
      validateEnv({
        ...preview,
        STRATEGY_DATA_KEYS: 'alias:' + key.toString('base64'),
      }),
    ).toThrow(/public development key/);
    expect(
      validateEnv({ ...preview, STRATEGY_DATA_KEYS: strategyKeys })
        .STRATEGY_KEYRING.active.id,
    ).toBe('k1');
  });

  it('defaults to api.jup.ag with the keyless 0.5 rps budget', () => {
    const env = validateEnv(required);
    expect(env.JUPITER_API_URL).toBe('https://api.jup.ag/swap/v1');
    expect(env.JUPITER_TRIGGER_API_URL).toBeUndefined();
    expect(env.JUPITER_API_KEY).toBeUndefined();
    expect(env.JUPITER_MAX_RPS).toBe(0.5);
  });

  it('raises the Jupiter default budget to 1 rps when a key is set', () => {
    expect(
      validateEnv({ ...required, JUPITER_API_KEY: 'k' }).JUPITER_MAX_RPS,
    ).toBe(1);
    expect(
      validateEnv({ ...required, JUPITER_API_KEY: 'k', JUPITER_MAX_RPS: '10' })
        .JUPITER_MAX_RPS,
    ).toBe(10);
  });

  it('rewrites a stale lite-api.jup.ag override to api.jup.ag', () => {
    const env = validateEnv({
      ...required,
      JUPITER_API_URL: 'https://lite-api.jup.ag/swap/v1/',
      JUPITER_TRIGGER_API_URL: 'https://lite-api.jup.ag/trigger/v1',
    });
    expect(env.JUPITER_API_URL).toBe('https://api.jup.ag/swap/v1');
    expect(env.JUPITER_TRIGGER_API_URL).toBe('https://api.jup.ag/trigger/v1');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(migrateJupiterUrl('https://jupiter.example/swap/v1')).toBe(
      'https://jupiter.example/swap/v1',
    );
  });

  it('rejects a non-positive JUPITER_MAX_RPS', () => {
    expect(() => validateEnv({ ...required, JUPITER_MAX_RPS: '0' })).toThrow(
      /JUPITER_MAX_RPS/,
    );
  });
});

describe('validateEnv — swap routing (Titan)', () => {
  it('defaults to Titan disabled and jupiter-only routing', () => {
    const env = validateEnv(required);
    expect(env.TITAN_API_KEY).toBeUndefined();
    expect(env.TITAN_API_URL).toBe('https://portal.api.titan.exchange');
    expect(env.TITAN_MAX_RPS).toBe(1);
    expect(env.TITAN_EXTRA_PROGRAM_IDS).toEqual([]);
    expect(env.TITAN_MAX_PRICE_DEVIATION_BPS).toBe(100);
    expect(env.SWAP_ROUTER_MODE).toBe('jupiter');
  });

  it('reads TITAN_MAX_PRICE_DEVIATION_BPS as integer bps in 1..10000', () => {
    expect(
      validateEnv({ ...required, TITAN_MAX_PRICE_DEVIATION_BPS: '250' })
        .TITAN_MAX_PRICE_DEVIATION_BPS,
    ).toBe(250);
    for (const bad of ['0', '10001', '1.5', 'abc']) {
      expect(() =>
        validateEnv({ ...required, TITAN_MAX_PRICE_DEVIATION_BPS: bad }),
      ).toThrow(/TITAN_MAX_PRICE_DEVIATION_BPS/);
    }
  });

  it('validates SWAP_ROUTER_MODE, rps values and program lists', () => {
    expect(
      validateEnv({ ...required, SWAP_ROUTER_MODE: 'SHADOW' }).SWAP_ROUTER_MODE,
    ).toBe('shadow');
    expect(() =>
      validateEnv({ ...required, SWAP_ROUTER_MODE: 'titan' }),
    ).toThrow(/SWAP_ROUTER_MODE/);
    expect(() => validateEnv({ ...required, TITAN_MAX_RPS: '0' })).toThrow(
      /TITAN_MAX_RPS/,
    );
    expect(
      validateEnv({ ...required, TITAN_EXTRA_PROGRAM_IDS: ' a , b ,' })
        .TITAN_EXTRA_PROGRAM_IDS,
    ).toEqual(['a', 'b']);
  });
});

describe('validateEnv — delegated MCP trading', () => {
  it('defaults to disabled with explicit empty allowlist', () => {
    const env = validateEnv(required);
    expect(env.MCP_DELEGATED_TRADES_ENABLED).toBe(false);
    expect(env.MCP_DELEGATED_TRADES_ALLOWED_USERS).toEqual([]);
  });

  it('refuses preview and incomplete production configuration', () => {
    const enabled = { ...required, MCP_DELEGATED_TRADES_ENABLED: 'true' };
    expect(() => validateEnv(enabled)).toThrow(/MCP OAuth/);
    expect(() =>
      validateEnv({ ...enabled, MCP_OAUTH_ENABLED: 'true' }),
    ).toThrow(/allowlist/);
    const configured = {
      ...enabled,
      MCP_OAUTH_ENABLED: 'true',
      MCP_DELEGATED_TRADES_ALLOWED_USERS: 'did:privy:test',
      PRIVY_MCP_SIGNER_QUORUM_ID: 'quorum-test',
      PRIVY_MCP_SIGNER_PRIVATE_KEY: 'key-test',
      PRIVY_POLICY_ADMIN_QUORUM_ID: 'quorum-admin',
      SIGNER_GATE_URL: 'http://signer-gate:3001',
      SIGNER_GATE_API_TOKEN: 'test-token-not-for-production',
    };
    expect(() => validateEnv(configured)).toThrow(
      /restricted API database role/,
    );
    expect(
      validateEnv({
        ...configured,
        POSTGRES_URL: 'postgres://oren_api_runtime:test@localhost:5432/oren',
      }).MCP_DELEGATED_TRADES_ENABLED,
    ).toBe(true);
    expect(() =>
      validateEnv({
        ...configured,
        MCP_DELEGATED_TRADES_ALLOWED_USERS: '*',
      }),
    ).toThrow(/MCP_DELEGATED_TRADES_PUBLIC=true instead of a wildcard/);
    expect(() =>
      validateEnv({
        ...configured,
        DEPLOYMENT_ENV: 'preview',
        PREVIEW_PR_NUMBER: '18',
        COMMIT_SHA: 'a'.repeat(40),
      }),
    ).toThrow(/PR preview/);
  });

  it('opens enrollment to all users only through the public flag', () => {
    const configured = {
      ...required,
      MCP_DELEGATED_TRADES_ENABLED: 'true',
      MCP_OAUTH_ENABLED: 'true',
      PRIVY_MCP_SIGNER_QUORUM_ID: 'quorum-test',
      PRIVY_MCP_SIGNER_PRIVATE_KEY: 'key-test',
      PRIVY_POLICY_ADMIN_QUORUM_ID: 'quorum-admin',
      SIGNER_GATE_URL: 'http://signer-gate:3001',
      SIGNER_GATE_API_TOKEN: 'test-token-not-for-production',
      POSTGRES_URL: 'postgres://oren_api_runtime:test@localhost:5432/oren',
    };
    expect(() => validateEnv(configured)).toThrow(/allowlist/);
    const open = validateEnv({
      ...configured,
      MCP_DELEGATED_TRADES_PUBLIC: 'true',
    });
    expect(open.MCP_DELEGATED_TRADES_PUBLIC).toBe(true);
    expect(open.MCP_DELEGATED_TRADES_ALLOWED_USERS).toEqual([]);
    expect(open.MCP_DELEGATED_MAX_PER_TRADE_USD).toBe(25);
    expect(open.MCP_DELEGATED_MAX_DAILY_USD).toBe(50);
    expect(() =>
      validateEnv({
        ...configured,
        MCP_DELEGATED_TRADES_PUBLIC: 'true',
        DEPLOYMENT_ENV: 'preview',
        PREVIEW_PR_NUMBER: '18',
        COMMIT_SHA: 'a'.repeat(40),
      }),
    ).toThrow(/PR preview/);
  });

  it('ignores the public flag while delegated trades are off', () => {
    expect(
      validateEnv({ ...required, MCP_DELEGATED_TRADES_PUBLIC: 'true' })
        .MCP_DELEGATED_TRADES_PUBLIC,
    ).toBe(false);
  });
});

describe('validateEnv — Drip', () => {
  it('keeps Drip off by default', () => {
    const env = validateEnv(required);
    expect(env.DRIP_ENABLED).toBe(false);
    expect(env.DRIP_API_KEY).toBeUndefined();
    expect(env.DRIP_API_BASE_URL).toBe('https://dripstack.com');
    expect(env.DRIP_PUBLIC_RESEARCH_ENABLED).toBe(false);
    expect(env.DRIP_REQUEST_TIMEOUT_MS).toBe(12_000);
  });

  it('parses the flags and server-only key', () => {
    const env = validateEnv({
      ...required,
      DRIP_ENABLED: 'true',
      DRIP_API_KEY: 'pk_drip_test',
      DRIP_PUBLIC_RESEARCH_ENABLED: 'true',
      DRIP_API_BASE_URL: 'https://dripstack.test/',
      DRIP_REQUEST_TIMEOUT_MS: '9000',
    });
    expect(env.DRIP_ENABLED).toBe(true);
    expect(env.DRIP_API_KEY).toBe('pk_drip_test');
    expect(env.DRIP_PUBLIC_RESEARCH_ENABLED).toBe(true);
    expect(env.DRIP_API_BASE_URL).toBe('https://dripstack.test');
    expect(env.DRIP_REQUEST_TIMEOUT_MS).toBe(9000);
  });
});

describe('validateEnv — CORS_ORIGIN', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  const production = {
    ...required,
    DEPLOYMENT_ENV: 'production',
    GROWTH_HASH_KEY: '0123456789abcdef'.repeat(4),
    CLIENT_LIMIT_SECRET: 'c'.repeat(32),
    STRATEGY_DATA_KEYS: strategyKeys,
  };

  it('keeps the permissive default outside production', () => {
    expect(validateEnv(required).CORS_ORIGIN).toBe('*');
    expect(warn).not.toHaveBeenCalled();
  });

  it('uses an explicit production origin list as is', () => {
    expect(
      validateEnv({
        ...production,
        CORS_ORIGIN: 'https://oren.finance,https://www.oren.finance',
        MCP_APP_ORIGIN: 'https://other.example',
      }).CORS_ORIGIN,
    ).toBe('https://oren.finance,https://www.oren.finance');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([undefined, '*'])(
    'falls back to MCP_APP_ORIGIN in production when CORS_ORIGIN is %s',
    (cors) => {
      expect(
        validateEnv({
          ...production,
          CORS_ORIGIN: cors,
          MCP_APP_ORIGIN: 'https://oren.finance/',
          DOMAIN: 'ignored.example',
        }).CORS_ORIGIN,
      ).toBe('https://oren.finance');
      expect(warn).toHaveBeenCalledTimes(1);
    },
  );

  it('falls back to https://DOMAIN in production', () => {
    expect(
      validateEnv({ ...production, CORS_ORIGIN: '*', DOMAIN: 'oren.finance' })
        .CORS_ORIGIN,
    ).toBe('https://oren.finance');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('refuses to start in production with no origin to fall back to', () => {
    expect(() => validateEnv({ ...production, CORS_ORIGIN: '*' })).toThrow(
      /CORS_ORIGIN/,
    );
  });
});

describe('validateEnv — client limiter secret', () => {
  const production = {
    ...required,
    DEPLOYMENT_ENV: 'production',
    GROWTH_HASH_KEY: '0123456789abcdef'.repeat(4),
    CORS_ORIGIN: 'https://oren.finance',
    STRATEGY_DATA_KEYS: strategyKeys,
  };
  const secret = 'c'.repeat(32);

  it('uses the development default outside production when unset', () => {
    expect(validateEnv(required).CLIENT_LIMIT_SECRET).toBe(
      DEVELOPMENT_CLIENT_LIMIT_SECRET,
    );
    expect(
      validateEnv({ ...required, CLIENT_LIMIT_SECRET: ' ' })
        .CLIENT_LIMIT_SECRET,
    ).toBe(DEVELOPMENT_CLIENT_LIMIT_SECRET);
  });

  it('requires it in production', () => {
    expect(() => validateEnv(production)).toThrow(
      /CLIENT_LIMIT_SECRET is required in production/,
    );
    expect(() =>
      validateEnv({
        ...production,
        CLIENT_LIMIT_SECRET: DEVELOPMENT_CLIENT_LIMIT_SECRET,
      }),
    ).toThrow(/development default/);
    expect(
      validateEnv({ ...production, CLIENT_LIMIT_SECRET: secret })
        .CLIENT_LIMIT_SECRET,
    ).toBe(secret);
  });

  it('refuses a short secret anywhere without echoing it', () => {
    const short = 'short-secret-value';
    for (const env of [required, production]) {
      let message = '';
      try {
        validateEnv({ ...env, CLIENT_LIMIT_SECRET: short });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toMatch(/at least 32 characters/);
      expect(message).not.toContain(short);
    }
  });
});

describe('validateEnv — chat models', () => {
  it('leaves model selection to the default OpenAI gateway with a $1 message cap', () => {
    const env = validateEnv(required);
    expect(env.AGENT_MODELS).toEqual([]);
    expect(env.AGENT_CHAT_GATEWAY).toBe('openai');
    expect(env.AGENT_MESSAGE_MAX_USD).toBe(1);
  });

  it('reads the enabled list, gateway and cap', () => {
    const env = validateEnv({
      ...required,
      AGENT_MODELS: 'fast, claude-opus,claude-opus',
      AGENT_CHAT_GATEWAY: 'Cencori',
      AGENT_MESSAGE_MAX_USD: '0.4',
    });
    expect(env.AGENT_MODELS).toEqual(['fast', 'claude-opus']);
    expect(env.AGENT_CHAT_GATEWAY).toBe('cencori');
    expect(env.AGENT_MESSAGE_MAX_USD).toBe(0.4);
  });

  it('refuses unknown model ids and gateways', () => {
    expect(() =>
      validateEnv({ ...required, AGENT_MODELS: 'fast,gpt-4o' }),
    ).toThrow(/AGENT_MODELS has unknown model ids: gpt-4o/);
    expect(() =>
      validateEnv({ ...required, AGENT_CHAT_GATEWAY: 'anthropic' }),
    ).toThrow(/AGENT_CHAT_GATEWAY/);
  });
});

describe('validateEnv — X cards', () => {
  it('defaults to cards off, 30 posts and no credit budget', () => {
    const env = validateEnv(required);
    expect(env.X_API_BEARER_TOKEN).toBeUndefined();
    expect(env.X_CARD_POSTS).toBe(30);
    expect(env.X_CARD_CREDITS_USD).toBe(0);
    expect(env.X_CARD_CREDITS_SINCE).toBeUndefined();
  });

  it('caps daily X spend at $5 unless set, and 0 turns the cap off', () => {
    expect(validateEnv(required).X_CARD_DAILY_USD_CAP).toBe(5);
    expect(
      validateEnv({ ...required, X_CARD_DAILY_USD_CAP: '0' })
        .X_CARD_DAILY_USD_CAP,
    ).toBe(0);
    expect(
      validateEnv({ ...required, X_CARD_DAILY_USD_CAP: '12.5' })
        .X_CARD_DAILY_USD_CAP,
    ).toBe(12.5);
    expect(() =>
      validateEnv({ ...required, X_CARD_DAILY_USD_CAP: '-1' }),
    ).toThrow('X_CARD_DAILY_USD_CAP');
  });

  it('clamps posts to 5..100 and reads the credit settings', () => {
    expect(validateEnv({ ...required, X_CARD_POSTS: '2' }).X_CARD_POSTS).toBe(
      5,
    );
    expect(validateEnv({ ...required, X_CARD_POSTS: '500' }).X_CARD_POSTS).toBe(
      100,
    );
    const env = validateEnv({
      ...required,
      X_CARD_CREDITS_USD: '25.5',
      X_CARD_CREDITS_SINCE: '2026-12-01',
    });
    expect(env.X_CARD_CREDITS_USD).toBe(25.5);
    expect(env.X_CARD_CREDITS_SINCE).toEqual(new Date('2026-12-01T00:00:00Z'));
  });

  it('fails at boot on a bad budget or day', () => {
    expect(() =>
      validateEnv({ ...required, X_CARD_CREDITS_USD: '-1' }),
    ).toThrow('X_CARD_CREDITS_USD');
    expect(() =>
      validateEnv({ ...required, X_CARD_CREDITS_SINCE: 'yesterday' }),
    ).toThrow('X_CARD_CREDITS_SINCE');
    expect(() => validateEnv({ ...required, X_CARD_POSTS: 'lots' })).toThrow(
      'X_CARD_POSTS',
    );
  });
});

describe('validateEnv — strategy data keys', () => {
  const production = {
    ...required,
    DEPLOYMENT_ENV: 'production',
    GROWTH_HASH_KEY: '0123456789abcdef'.repeat(4),
    CORS_ORIGIN: 'https://oren.finance',
    CLIENT_LIMIT_SECRET: 'c'.repeat(32),
  };

  it('requires real keys in production and uses the development key elsewhere', () => {
    // Catches production booting with the public development key.
    expect(() => validateEnv(production)).toThrow(
      /STRATEGY_DATA_KEYS is required in production/,
    );
    const dev = validateEnv(required).STRATEGY_KEYRING.active;
    expect(dev.id).toBe('dev');
    expect(() =>
      validateEnv({
        ...production,
        STRATEGY_DATA_KEYS:
          strategyKeys + ',renamed:' + dev.key.toString('base64'),
      }),
    ).toThrow(/public development key/);
    const ring = validateEnv({
      ...production,
      STRATEGY_DATA_KEYS: `k2:${Buffer.alloc(32, 9).toString('base64')},${strategyKeys}`,
      STRATEGY_DATA_KEY_ACTIVE: 'k1',
    }).STRATEGY_KEYRING;
    expect([ring.active.id, [...ring.keys.keys()]]).toEqual([
      'k1',
      ['k2', 'k1'],
    ]);
  });

  it('refuses a malformed keyring at boot without echoing key material', () => {
    const short = `k1:${strategyKey.slice(0, 24)}`;
    let message = '';
    try {
      validateEnv({ ...required, STRATEGY_DATA_KEYS: short });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/STRATEGY_DATA_KEYS key "k1" must be 32 bytes/);
    expect(message).not.toContain(strategyKey.slice(0, 24));
  });
});

describe('validateEnv — SENTRY_DSN', () => {
  // A mistyped DSN must stop the boot, not leave production without reports.
  it('accepts a Sentry DSN and refuses anything else without echoing it', () => {
    const dsn = 'https://abc123@o42.ingest.sentry.io/4507';
    expect(validateEnv({ ...required, SENTRY_DSN: dsn }).SENTRY_DSN).toBe(dsn);
    expect(() =>
      validateEnv({ ...required, SENTRY_DSN: 'http://leaky-key@sentry.io' }),
    ).toThrow(/SENTRY_DSN/);
    try {
      validateEnv({ ...required, SENTRY_DSN: 'http://leaky-key@sentry.io' });
    } catch (error) {
      expect(String(error)).not.toContain('leaky-key');
    }
  });
});
