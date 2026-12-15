import type { Provider } from '@nestjs/common';
import { Connection } from '@solana/web3.js';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';

type SolanaEnv = Pick<AppEnv, 'SOLANA_NETWORK' | 'ALCHEMY_API_KEY'>;

/** The one Solana RPC endpoint: Alchemy on SOLANA_NETWORK. Contains the API key; never log it. */
export function solanaRpcUrl(env: SolanaEnv): string {
  return `https://solana-${env.SOLANA_NETWORK}.g.alchemy.com/v2/${env.ALCHEMY_API_KEY}`;
}

/** Alchemy's streaming endpoint, unless ALCHEMY_SOLANA_WS_URL overrides it. */
export function solanaWebsocketUrl(
  env: SolanaEnv & Pick<AppEnv, 'ALCHEMY_SOLANA_WS_URL'>,
): string {
  return (
    env.ALCHEMY_SOLANA_WS_URL ??
    `wss://solana-${env.SOLANA_NETWORK}.streaming.alchemy.com/v2/${env.ALCHEMY_API_KEY}`
  );
}

/** For processes without Nest (the signer gate). Inside Nest, inject SOLANA_CONNECTION. */
export function createSolanaConnection(env: SolanaEnv): Connection {
  return new Connection(solanaRpcUrl(env), 'confirmed');
}

export const SOLANA_CONNECTION = Symbol('SOLANA_CONNECTION');

export const solanaConnectionProvider: Provider = {
  provide: SOLANA_CONNECTION,
  inject: [APP_ENV],
  useFactory: createSolanaConnection,
};
