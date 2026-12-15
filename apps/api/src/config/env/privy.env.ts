import { flag, InvalidEnvError, requireSet, text } from '../env-fields';
import type { SolanaNetwork } from './solana.env';

const PRIVY_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Privy app credentials and native gas sponsorship. */
export interface PrivyEnv {
  PRIVY_APP_ID?: string;
  PRIVY_APP_SECRET?: string;
  /** Native sponsorship is opt-in and applies only to eligible reviewed trades. */
  PRIVY_REVIEWED_GAS_SPONSORSHIP?: boolean;
  PRIVY_MCP_GAS_SPONSORSHIP?: boolean;
  /** Public funded system account used ONLY for unsigned fee-free simulations. */
  PRIVY_GAS_SIMULATION_PAYER?: string;
}

export const privyFields = {
  PRIVY_APP_ID: text(),
  PRIVY_APP_SECRET: text(),
  PRIVY_REVIEWED_GAS_SPONSORSHIP: flag(false),
  PRIVY_MCP_GAS_SPONSORSHIP: flag(false),
  PRIVY_GAS_SIMULATION_PAYER: text(),
};

export function checkGasSponsorship(
  fields: {
    PRIVY_APP_ID?: string;
    PRIVY_APP_SECRET?: string;
    PRIVY_REVIEWED_GAS_SPONSORSHIP: boolean;
    PRIVY_MCP_GAS_SPONSORSHIP: boolean;
    PRIVY_GAS_SIMULATION_PAYER?: string;
    SOLANA_NETWORK: SolanaNetwork;
  },
  environment: string | undefined,
) {
  if (
    !fields.PRIVY_REVIEWED_GAS_SPONSORSHIP &&
    !fields.PRIVY_MCP_GAS_SPONSORSHIP
  )
    return;
  if (environment === 'preview' || fields.SOLANA_NETWORK !== 'mainnet')
    throw new InvalidEnvError(
      'Trade gas sponsorship requires a non-preview mainnet deployment',
    );
  requireSet(fields, ['PRIVY_APP_ID', 'PRIVY_APP_SECRET']);
  const payer = fields.PRIVY_GAS_SIMULATION_PAYER;
  if (!payer || !PRIVY_ADDRESS.test(payer))
    throw new InvalidEnvError(
      'Trade gas sponsorship requires PRIVY_GAS_SIMULATION_PAYER',
    );
}
