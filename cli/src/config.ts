import { homedir } from 'node:os';
import { join } from 'node:path';

export const API_ORIGIN = (process.env.OREN_API ?? 'https://api.oren.finance').replace(/\/$/, '');
export const MCP_URL = `${API_ORIGIN}/mcp`;
/** Oren's agent, streamed as the signed-in wallet. */
export const AGENT_URL = `${API_ORIGIN}/mcp/agent`;

/** Read and prepare only. Every trade is signed by the user in their own wallet. */
/** `oren.agent` is only granted to this app's /oren-terminal/callback sign-ins. */
export const SCOPES = 'openid offline_access oren.read oren.trade.prepare oren.agent';

export const CONFIG_DIR = process.env.OREN_CONFIG_DIR ?? join(homedir(), '.config', 'oren');

export const MAX_TRADE_USD = 100_000;
