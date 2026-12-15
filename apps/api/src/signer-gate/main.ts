import 'reflect-metadata';
import { gateFailureCode } from './failure-code';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { PrivyClient } from '@privy-io/node';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { ownerProofSchema } from '../mcp-auth/grant-owner-proof';
import { AlchemyClient } from '../alchemy/alchemy.client';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { ApprovalRpc } from '../execution/approval-rpc.service';
import { JupiterGateway } from '../execution/jupiter/jupiter-gateway';
import { JupiterClient } from '../execution/jupiter/jupiter.client';
import { TokensClient } from '../tokens/tokens.client';
import { TokensService } from '../tokens/tokens.service';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { createSolanaConnection } from '../alchemy/solana-connection';
import {
  signerGateClientEnv,
  validateSignerGateEnv,
} from '../config/signer-gate-env';
import * as schema from '../database/schema';
import { ScheduledJob } from '../common/jobs/scheduled-jobs';
import {
  SignerGateService,
  type SignerGateConfig,
} from './signer-gate.service';

async function readBody(request: AsyncIterable<Buffer | string>) {
  let text = '';
  for await (const chunk of request) {
    text += chunk.toString();
    if (text.length > 4096) throw new Error('Request too large');
  }
  return JSON.parse(text) as Record<string, unknown>;
}

const logger = new Logger('SignerGate');

function authorized(value: string | undefined, token: string) {
  const actual = value?.replace(/^Bearer\s+/i, '') ?? '';
  const left = Buffer.from(actual);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

function main() {
  Logger.overrideLogger(new ConsoleLogger({ json: true, colors: false }));
  const env = validateSignerGateEnv(process.env);
  const clientEnv = signerGateClientEnv(env);
  const active = env.SIGNER_GATE_ENABLED;
  const token = env.SIGNER_GATE_API_TOKEN;
  const config: SignerGateConfig = {
    enabled: active,
    appId: env.PRIVY_APP_ID,
    appSecret: env.PRIVY_APP_SECRET,
    apiPublicKeyDerBase64: env.SIGNER_GATE_API_PUBLIC_KEY,
    gatePrivateKeyDerBase64: env.SIGNER_GATE_PRIVATE_KEY,
    signerQuorumId: env.SIGNER_GATE_QUORUM_ID,
    policyId: env.SIGNER_GATE_POLICY_ID,
    policyOwnerId: env.SIGNER_GATE_POLICY_OWNER_ID,
    policyHash: env.SIGNER_GATE_POLICY_HASH,
    allowedUsers: new Set(env.SIGNER_GATE_ALLOWED_USERS),
    publicAccess: env.SIGNER_GATE_PUBLIC,
    buysEnabled: env.SIGNER_GATE_BUYS_ENABLED,
    sellsEnabled: env.SIGNER_GATE_SELLS_ENABLED,
    gasSponsorship: env.SIGNER_GATE_GAS_SPONSORSHIP,
    simulationPayer: env.PRIVY_GAS_SIMULATION_PAYER,
  };
  const client = postgres(env.POSTGRES_URL, { max: 5 });
  const db = drizzle(client, { schema });
  const privy = new PrivyClient({
    appId: config.appId,
    appSecret: config.appSecret,
  });
  const alchemy = new AlchemyClient(clientEnv);
  const jupiter = new JupiterClient({}, new JupiterGateway(clientEnv));
  const gate = new SignerGateService(config, {
    db,
    jupiter,
    tokens: new TokensService(new TokensClient(clientEnv)),
    rpc: new ApprovalRpc(alchemy),
    connection: createSolanaConnection(clientEnv),
    privy,
    auth: new PrivyWalletAuth(config.appId, config.appSecret),
  });
  // Every waiting execution has a way out even when no client polls it:
  // rebroadcast, settle on chain, or release once it can no longer land.
  const sweeper = new ScheduledJob(
    {
      name: 'delegated-execution-sweep',
      intervalMs: 60_000,
      firstRunAfterMs: 30_000,
      run: async () => {
        await gate.sweep();
      },
    },
    new Logger('SignerGateSweep'),
  );
  sweeper.start();
  process.on('SIGTERM', () => {
    sweeper.stop();
    void client.end({ timeout: 5 });
  });
  createServer((request, response) => {
    void (async () => {
      response.setHeader('Content-Type', 'application/json');
      response.setHeader('Cache-Control', 'no-store');
      if (request.url === '/health' && request.method === 'GET') {
        // Null when the switch cannot be read; signing fails closed then too.
        const signingHalted = await gate.signingHalted().catch(() => null);
        response.end(
          JSON.stringify({ ok: true, signingEnabled: active, signingHalted }),
        );
        return;
      }
      if (!authorized(request.headers.authorization, token)) {
        response.statusCode = 401;
        response.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      try {
        if (request.method !== 'POST') throw new Error('Unsupported method');
        const body = await readBody(request);
        const ownerProof = ownerProofSchema.safeParse(body.authorization);
        let result: unknown;
        if (
          request.url === '/challenge' &&
          typeof body.intentId === 'string' &&
          typeof body.idempotencyKey === 'string'
        )
          result = await gate.challenge(body.intentId, body.idempotencyKey);
        else if (
          request.url === '/slippage-retry' &&
          typeof body.executionId === 'string'
        )
          result = await gate.slippageRetry(body.executionId);
        else if (
          request.url === '/abort-unsigned' &&
          typeof body.executionId === 'string'
        )
          result = await gate.abortUnsigned(body.executionId);
        else if (
          request.url === '/complete' &&
          typeof body.executionId === 'string' &&
          typeof body.apiSignatureBase64 === 'string'
        )
          result = await gate.complete(
            body.executionId,
            body.apiSignatureBase64,
          );
        else if (
          request.url === '/reconcile' &&
          typeof body.executionId === 'string'
        )
          result = await gate.reconcile(body.executionId);
        else if (request.url === '/grant/limits')
          result = await gate.grantLimits();
        else if (
          request.url === '/grant/prepare' &&
          ownerProof.success &&
          typeof body.allowSell === 'boolean' &&
          typeof body.perTradeUsd === 'number' &&
          typeof body.dailyUsd === 'number' &&
          typeof body.maxSlippageBps === 'number' &&
          (typeof body.durationHours === 'number' ||
            body.durationHours === null)
        )
          result = await gate.prepareGrant(ownerProof.data, {
            allowSell: body.allowSell,
            perTradeUsd: body.perTradeUsd,
            dailyUsd: body.dailyUsd,
            maxSlippageBps: body.maxSlippageBps,
            durationHours: body.durationHours,
          });
        else if (
          request.url === '/grant/activate' &&
          ownerProof.success &&
          typeof body.delegationId === 'string'
        )
          result = await gate.activateGrant(ownerProof.data, body.delegationId);
        else if (
          request.url === '/grant/revoke' &&
          ownerProof.success &&
          typeof body.delegationId === 'string'
        )
          result = await gate.revokeGrant(ownerProof.data, body.delegationId);
        else throw new Error('Invalid gate request');
        response.end(JSON.stringify(result));
      } catch (error) {
        // Privy and RPC failures can contain payloads; return only a fixed code.
        response.statusCode = 409;
        const code = gateFailureCode(error);
        response.end(JSON.stringify({ error: code }));
        logger.error({ msg: 'Signer gate request rejected', code });
      }
    })();
  }).listen(env.SIGNER_GATE_PORT, '0.0.0.0');
}

main();
