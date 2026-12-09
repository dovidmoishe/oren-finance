import { HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AgentStreamEvent } from '../../types/agent';
import type { VerifiedAgentCaller } from '../agent/agent.service';
import type { AgentUsageLimit } from '../common/rate-limit';
import type { requireMcpAccess } from './mcp-resource';
import type { McpClientKind } from './oauth-runtime';

const logger = new Logger('McpAgent');

/** Same cap as the app composer and POST /api/agent/message. */
const MESSAGE_MAX_LENGTH = 4_000;

export interface McpAgentDeps {
  appOrigin: string;
  /** Where clients discover how to sign in again after a 401. */
  resourceMetadataUrl: string;
  access(req: Request): ReturnType<typeof requireMcpAccess>;
  /** The registered client family, from its redirect URIs. */
  clientKind(clientId: string): Promise<McpClientKind | undefined>;
  agent: {
    streamMessage(
      body: {
        walletAddress: string;
        threadId?: string;
        message: string;
        model?: string;
      },
      signal: AbortSignal,
      access: VerifiedAgentCaller,
    ): AsyncIterable<AgentStreamEvent>;
  };
  usage: AgentUsageLimit;
  /** The user's saved chat model, whose weight each message spends. Without it a message costs 1. */
  models?: {
    resolve(userId: string): Promise<{ id: string; weight: number }>;
  };
}

function readBody(
  body: unknown,
): { message: string; threadId?: string } | string {
  if (!body || typeof body !== 'object') return 'Send a JSON body.';
  const { message, threadId } = body as Record<string, unknown>;
  if (typeof message !== 'string' || !message.trim())
    return 'message is required.';
  if (message.length > MESSAGE_MAX_LENGTH)
    return `message must be at most ${MESSAGE_MAX_LENGTH} characters.`;
  if (
    threadId !== undefined &&
    (typeof threadId !== 'string' || !threadId || threadId.length > 100)
  )
    return 'threadId must be a thread id.';
  return { message, ...(threadId ? { threadId } : {}) };
}

/**
 * The Oren agent for the Oren Terminal, streamed as SSE. Other MCP clients
 * bring their own model, so only terminal sign-ins get `oren.agent`.
 * It runs as the signed-in wallet and never prepares wallet transactions:
 * trades come back as quotes the client turns into intents the user approves.
 */
export async function handleMcpAgentRequest(
  req: Request,
  res: Response,
  deps: McpAgentDeps,
) {
  if (req.headers.origin && req.headers.origin !== deps.appOrigin)
    return res.sendStatus(403);
  let connection: Awaited<ReturnType<typeof requireMcpAccess>>;
  try {
    connection = await deps.access(req);
  } catch (error) {
    // Access could not be checked (not denied): report unavailable, not 401.
    logger.warn(
      `MCP access check failed: error=${error instanceof Error ? error.name : 'Error'}`,
    );
    return res.sendStatus(503);
  }
  if (!connection) {
    res.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${deps.resourceMetadataUrl}"`,
    );
    return res.sendStatus(401);
  }
  if (
    !connection.tokenScopes.has('oren.agent') ||
    (await deps.clientKind(connection.clientId)) !== 'terminal'
  )
    return res
      .status(403)
      .json({ message: 'Only the Oren Terminal can chat with the agent.' });

  const body = readBody(req.body);
  if (typeof body === 'string') return res.status(400).json({ message: body });

  let model: { id: string; weight: number } | undefined;
  try {
    model = await deps.models?.resolve(connection.userId);
    deps.usage.assertAllowed(connection.wallet, res, model?.weight ?? 1);
  } catch (error) {
    if (error instanceof HttpException)
      return res.status(error.getStatus()).json(error.getResponse());
    throw error;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write(': connected\n\n');

  const abort = new AbortController();
  const onClose = () => abort.abort();
  res.on('close', onClose);
  const keepAlive = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(': keepalive\n\n');
  }, 15_000);

  try {
    for await (const event of deps.agent.streamMessage(
      {
        walletAddress: connection.wallet,
        message: body.message,
        threadId: body.threadId,
        ...(model ? { model: model.id } : {}),
      },
      abort.signal,
      { userId: connection.userId, surface: 'terminal' },
    )) {
      if (res.writableEnded || res.destroyed) break;
      // A slow reader holds the turn back instead of piling events up in memory.
      if (!res.write(`data: ${JSON.stringify(event)}\n\n`))
        await new Promise<void>((resolve) => {
          const done = () => {
            res.off('drain', done);
            res.off('close', done);
            resolve();
          };
          res.on('drain', done);
          res.on('close', done);
        });
    }
  } finally {
    clearInterval(keepAlive);
    res.off('close', onClose);
    if (!res.writableEnded && !res.destroyed) res.end();
  }
}
