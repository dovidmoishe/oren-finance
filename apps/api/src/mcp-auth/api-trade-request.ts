import { z } from 'zod';
import type {
  mcpApiTradeGrants,
  mcpConnections,
  mcpTradeIntents,
} from '../database/schema';
import { SPONSORED_SOLANA_CHAIN } from '../execution/gas-sponsorship';
import {
  grantExpired,
  MAX_GRANT_MS,
  TRADE_CONNECTION_TTL_MS,
} from './grant-duration';

/** The only Privy request shapes the API will co-sign. */
export const requestSchema = z
  .object({
    version: z.literal(1),
    method: z.literal('POST'),
    url: z.string(),
    body: z.union([
      z
        .object({
          method: z.literal('signTransaction'),
          chain_type: z.literal('solana'),
          params: z
            .object({
              transaction: z.string().min(1).max(1644),
              encoding: z.literal('base64'),
            })
            .strict(),
        })
        .strict(),
      z
        .object({
          method: z.literal('signAndSendTransaction'),
          chain_type: z.literal('solana'),
          caip2: z.literal(SPONSORED_SOLANA_CHAIN),
          sponsor: z.literal(true),
          reference_id: z.uuid(),
          params: z
            .object({
              transaction: z.string().min(1).max(1644),
              encoding: z.literal('base64'),
            })
            .strict(),
        })
        .strict(),
    ]),
    headers: z
      .object({
        'privy-app-id': z.string(),
        'privy-idempotency-key': z.uuid(),
        'privy-request-expiry': z.string().regex(/^\d{13}$/),
      })
      .strict(),
  })
  .strict();

/** Pure: decode and strictly parse a canonical Privy request the gate sent. */
export function parseCanonicalRequest(encoded: string | undefined) {
  if (
    !encoded ||
    encoded.length > 8192 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  )
    throw new Error('Invalid canonical signing request');
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded)
    throw new Error('Invalid request encoding');
  const request = requestSchema.parse(JSON.parse(bytes.toString('utf8')));
  return { encoded, bytes, request };
}

/**
 * Pure: the API's own grant and the agent's connection still allow signing
 * this intent at `expiry`. Checked under the grant's row lock.
 */
export function independentGrantActive(input: {
  grant: typeof mcpApiTradeGrants.$inferSelect;
  connection: typeof mcpConnections.$inferSelect | undefined;
  actor: Pick<
    typeof mcpConnections.$inferSelect,
    'clientId' | 'userId' | 'walletId' | 'wallet'
  >;
  intent: Pick<
    typeof mcpTradeIntents.$inferSelect,
    'side' | 'slippageBps' | 'expiresAt'
  >;
  expiry: number;
  now?: number;
}) {
  const { grant, connection, actor, intent, expiry } = input;
  const now = input.now ?? Date.now();
  return (
    grant.status === 'active' &&
    grant.userId === actor.userId &&
    grant.walletId === actor.walletId &&
    grant.wallet === actor.wallet &&
    !!grant.activatedAt &&
    !grantExpired(grant.expiresAt, expiry) &&
    !(
      grant.expiresAt !== null &&
      grant.expiresAt.getTime() - grant.createdAt.getTime() > MAX_GRANT_MS
    ) &&
    !(intent.side === 'sell' && !grant.allowSell) &&
    intent.slippageBps <= grant.maxSlippageBps &&
    !!connection &&
    !connection.revokedAt &&
    connection.clientId === actor.clientId &&
    connection.userId === actor.userId &&
    connection.walletId === actor.walletId &&
    connection.wallet === actor.wallet &&
    connection.createdAt > grant.activatedAt &&
    connection.createdAt.getTime() + TRADE_CONNECTION_TTL_MS > now &&
    connection.scopes.split(/\s+/).includes('oren.trade.execute') &&
    expiry > now &&
    intent.expiresAt.getTime() > now
  );
}
