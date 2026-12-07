import { z } from 'zod';
import {
  isGrantUsdAmount,
  MAX_GRANT_DAILY_USD,
  MAX_MCP_TRADE_USD,
} from '../../mcp-auth/grant-spend-limits';
import { MAX_GRANT_HOURS } from '../../mcp-auth/grant-duration';
import { ownerProofSchema } from '../../mcp-auth/grant-owner-proof';

export const grantSettingsSchema = z
  .object({
    allowSell: z.boolean(),
    perTradeUsd: z.number().max(MAX_MCP_TRADE_USD).refine(isGrantUsdAmount),
    dailyUsd: z.number().max(MAX_GRANT_DAILY_USD).refine(isGrantUsdAmount),
    maxSlippageBps: z.number().int().min(1).max(50),
    durationHours: z.number().int().min(1).max(MAX_GRANT_HOURS).nullable(),
  })
  .refine((value) => value.dailyUsd >= value.perTradeUsd);

/** POST /mcp/delegation/authorization: which owner message to sign. */
export const ownerChallengeBody = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('prepare'),
    settings: grantSettingsSchema,
    signerId: z.string().min(1).max(256),
    policyId: z.string().min(1).max(256),
  }),
  z.object({ action: z.literal('activate'), delegationId: z.uuid() }),
  z.object({ action: z.literal('revoke'), delegationId: z.uuid() }),
]);

export const prepareGrantBody = z.object({
  settings: grantSettingsSchema,
  authorization: ownerProofSchema,
});

/** Activate and revoke both name the grant and carry the owner's signature. */
export const grantActionBody = z.object({
  delegationId: z.uuid(),
  authorization: ownerProofSchema,
});
