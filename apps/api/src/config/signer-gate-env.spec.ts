import { signerGateClientEnv, validateSignerGateEnv } from './signer-gate-env';

const gate = {
  DEPLOYMENT_ENV: 'production',
  SIGNER_GATE_API_TOKEN: 't'.repeat(32),
  SIGNER_GATE_ALLOWED_USERS: 'did:privy:a, did:privy:b',
  PRIVY_APP_ID: 'app',
  PRIVY_APP_SECRET: 'secret',
  SIGNER_GATE_API_PUBLIC_KEY: 'pub',
  SIGNER_GATE_PRIVATE_KEY: 'priv',
  SIGNER_GATE_QUORUM_ID: 'quorum',
  SIGNER_GATE_POLICY_ID: 'policy',
  SIGNER_GATE_POLICY_OWNER_ID: 'owner',
  SIGNER_GATE_POLICY_HASH: 'hash',
  POSTGRES_URL: 'postgres://oren_signer_gate:x@db:5432/oren',
  ALCHEMY_API_KEY: 'alchemy',
  TOKENS_API_KEY: 'tokens',
};

describe('signer gate environment', () => {
  it('needs only the gate variables, not the API ones', () => {
    const env = validateSignerGateEnv(gate);
    expect(env.SIGNER_GATE_PORT).toBe(3001);
    expect(env.SIGNER_GATE_ENABLED).toBe(false);
    expect(env.SIGNER_GATE_ALLOWED_USERS).toEqual([
      'did:privy:a',
      'did:privy:b',
    ]);
    expect(signerGateClientEnv(env)).toEqual({
      ALCHEMY_API_KEY: 'alchemy',
      SOLANA_NETWORK: 'mainnet',
      JUPITER_API_KEY: undefined,
      JUPITER_MAX_RPS: 1,
      TOKENS_API_BASE_URL: 'https://api.tokens.xyz',
      TOKENS_API_KEY: 'tokens',
    });
  });

  it('honors SOLANA_NETWORK like the API', () => {
    expect(
      validateSignerGateEnv({ ...gate, SOLANA_NETWORK: 'devnet' })
        .SOLANA_NETWORK,
    ).toBe('devnet');
    expect(() =>
      validateSignerGateEnv({ ...gate, SOLANA_NETWORK: 'testnet' }),
    ).toThrow(/SOLANA_NETWORK/);
  });

  it('turns switches on only for the exact string "true"', () => {
    const env = validateSignerGateEnv({
      ...gate,
      SIGNER_GATE_ENABLED: 'true',
      SIGNER_GATE_BUYS_ENABLED: '1',
    });
    expect(env.SIGNER_GATE_ENABLED).toBe(true);
    expect(env.SIGNER_GATE_BUYS_ENABLED).toBe(false);
  });

  it.each([
    [{ DEPLOYMENT_ENV: 'development' }, /only in production/],
    [{ PRIVY_APP_SECRET: ' ' }, /Missing required.*PRIVY_APP_SECRET/],
    [{ SIGNER_GATE_API_TOKEN: 'short' }, /too short/],
    [{ SIGNER_GATE_PORT: '70000' }, /SIGNER_GATE_PORT/],
    [{ SIGNER_GATE_ALLOWED_USERS: '*' }, /wildcard/],
    [{ SIGNER_GATE_ALLOWED_USERS: '' }, /SIGNER_GATE_PUBLIC=true/],
    [{ SIGNER_GATE_GAS_SPONSORSHIP: 'true' }, /PRIVY_GAS_SIMULATION_PAYER/],
    [{ POSTGRES_URL: 'postgres://oren:x@db/oren' }, /restricted database role/],
  ])('refuses to start with %p', (change, message) => {
    expect(() => validateSignerGateEnv({ ...gate, ...change })).toThrow(
      message,
    );
  });

  it('opens to every user only through SIGNER_GATE_PUBLIC', () => {
    expect(
      validateSignerGateEnv({
        ...gate,
        SIGNER_GATE_ALLOWED_USERS: '',
        SIGNER_GATE_PUBLIC: 'true',
      }).SIGNER_GATE_PUBLIC,
    ).toBe(true);
  });
});
