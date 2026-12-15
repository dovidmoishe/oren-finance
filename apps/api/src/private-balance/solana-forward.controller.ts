import {
  All,
  BadGatewayException,
  Controller,
  HttpException,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  FORWARD_TIMEOUT_MS,
  ForwardRefused,
  RESPONSE_HEADERS,
  assertAllowedRpc,
  assertForwardMethod,
  relayedSendPayload,
  transactionFeePayer,
  forwardHeaders,
  forwardQuery,
  forwardTarget,
  type ForwardRoute,
} from './gloam-forward';

/** How long the relay's fee-payer address is reused before it is read again. */
const RELAYER_TTL_MS = 5 * 60_000;

/**
 * Passes the Gloam SDK's calls on to Gloam's Solana endpoints for signed-in
 * users. Gloam answers servers but refuses pages on other sites, so a browser
 * app needs this in between. The routes mirror Gloam's paths, which lets the
 * SDK use the API origin as its `baseUrl` unchanged.
 *
 * Nothing here can spend: proof requests arrive encrypted to the prover's
 * enclave, relayed transactions are already signed by the private account, and
 * the RPC only reads, except to rebroadcast a transaction the relay already paid
 * for and signed.
 */
// Hot path: the guard verifies the token but skips loading the Privy user.
@SessionOnly()
@Controller('solana')
export class SolanaForwardController {
  private readonly logger = new Logger(SolanaForwardController.name);
  private relayerCache?: { address: string; at: number };

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @All('rpc')
  rpc(@Req() req: Request, @Res() res: Response) {
    return this.forward('rpc', '', req, res);
  }

  @All('relay')
  relay(@Req() req: Request, @Res() res: Response) {
    return this.forward('relay', '', req, res);
  }

  @All('spr/*path')
  spr(
    @Param('path') path: string | string[],
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.forward(
      'spr',
      Array.isArray(path) ? path.join('/') : path,
      req,
      res,
    );
  }

  /** Gloam's relay fee payer, the only payer whose transactions may be rebroadcast here. */
  private async relayer(): Promise<string> {
    const cached = this.relayerCache;
    if (cached && Date.now() - cached.at < RELAYER_TTL_MS)
      return cached.address;
    let address: unknown;
    try {
      const res = await fetch(
        `${this.env.GLOAM_SOLANA_BASE_URL}/api/solana/relay`,
        { redirect: 'error', signal: AbortSignal.timeout(10_000) },
      );
      address = ((await res.json()) as { relayer?: unknown }).relayer;
    } catch (error) {
      // Treated as a missing relayer below, which answers 502.
      this.logger.warn(
        `Gloam relayer lookup failed: error=${error instanceof Error ? error.name : 'Error'}`,
      );
      address = undefined;
    }
    if (
      typeof address !== 'string' ||
      !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    )
      throw new BadGatewayException('Private balance service did not answer');
    this.relayerCache = { address, at: Date.now() };
    return address;
  }

  private async forward(
    route: ForwardRoute,
    subPath: string,
    req: Request,
    res: Response,
  ) {
    // 404, not 503: a relay caller treats a 5xx as "may have been sent".
    if (!this.env.PRIVATE_BALANCE_ENABLED) throw new NotFoundException();

    const body = Buffer.isBuffer(req.body) ? req.body : undefined;
    let target: string;
    try {
      assertForwardMethod(route, req.method);
      target = forwardTarget(
        this.env.GLOAM_SOLANA_BASE_URL,
        route,
        subPath,
        forwardQuery(route, req.originalUrl),
      );
      if (route === 'rpc') {
        const send = relayedSendPayload(body);
        if (send === undefined) assertAllowedRpc(body);
        else if ((await transactionFeePayer(send)) !== (await this.relayer()))
          throw new ForwardRefused(
            'Only relayed transactions can be sent',
            403,
          );
      }
    } catch (error) {
      if (error instanceof ForwardRefused)
        throw new HttpException(error.message, error.status);
      throw error;
    }

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(target, {
        method: req.method,
        headers: {
          ...forwardHeaders(req.headers),
          // Counts relayed payments and cash outs to Oren's partner account.
          // Added here so the key never reaches the browser.
          ...(route === 'relay' &&
          req.method === 'POST' &&
          this.env.GLOAM_PARTNER_API_KEY
            ? { authorization: `Bearer ${this.env.GLOAM_PARTNER_API_KEY}` }
            : {}),
        },
        body: req.method === 'POST' ? new Uint8Array(body ?? []) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(
        `Gloam forward failed: route=${route} error=${error instanceof Error ? error.name : 'Error'}`,
      );
      throw new BadGatewayException('Private balance service did not answer');
    }

    const exposed: string[] = [];
    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value === null) continue;
      res.setHeader(name, value);
      exposed.push(name);
    }
    // A cross-origin page can only read these if they are named here.
    res.setHeader('access-control-expose-headers', exposed.join(', '));
    res.setHeader('cache-control', 'no-store');
    res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
  }
}
