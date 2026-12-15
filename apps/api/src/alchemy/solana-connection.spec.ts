import { solanaRpcUrl, solanaWebsocketUrl } from './solana-connection';

describe('Solana endpoints', () => {
  it('follows SOLANA_NETWORK', () => {
    expect(
      solanaRpcUrl({ SOLANA_NETWORK: 'mainnet', ALCHEMY_API_KEY: 'k' }),
    ).toBe('https://solana-mainnet.g.alchemy.com/v2/k');
    expect(
      solanaRpcUrl({ SOLANA_NETWORK: 'devnet', ALCHEMY_API_KEY: 'k' }),
    ).toBe('https://solana-devnet.g.alchemy.com/v2/k');
  });

  it('prefers an explicit websocket URL', () => {
    const env = { SOLANA_NETWORK: 'mainnet' as const, ALCHEMY_API_KEY: 'k' };
    expect(solanaWebsocketUrl(env)).toBe(
      'wss://solana-mainnet.streaming.alchemy.com/v2/k',
    );
    expect(
      solanaWebsocketUrl({ ...env, ALCHEMY_SOLANA_WS_URL: 'wss://custom' }),
    ).toBe('wss://custom');
  });
});
