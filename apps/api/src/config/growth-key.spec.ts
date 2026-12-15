import { validateGrowthCliEnv } from './growth-cli-env';
import { validateEnv } from './env.schema';

const production = {
  NODE_ENV: 'production',
  POSTGRES_URL: 'postgres://test',
  TOKENS_API_KEY: 'tokens-test',
  ALCHEMY_API_KEY: 'alchemy-test',
  CLIENT_LIMIT_SECRET: 'c'.repeat(32),
  DOMAIN: 'oren.finance',
  // The API also needs its strategy data keys in production; set so the growth key is what fails.
  STRATEGY_DATA_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
};

it.each([undefined, ' ', 'short', 'x'.repeat(64)])(
  'rejects unsafe growth keys in both production processes (%#)',
  (key) => {
    const source = { ...production, GROWTH_HASH_KEY: key };
    expect(() => validateEnv(source)).toThrow(/GROWTH_HASH_KEY/);
    expect(() => validateGrowthCliEnv(source)).toThrow(/GROWTH_HASH_KEY/);
  },
);
