import {
  All,
  BadGatewayException,
  Controller,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  FORWARD_TIMEOUT_MS,
  ForwardRefused,
  RESPONSE_HEADERS,
  assertAllowedRpc,
  assertForwardMethod,
  forwardHeaders,
  forwardQuery,
  forwardTarget,
  type ForwardRoute,
} from './gloam-forward';

/**
 * Passes the Gloam SDK's calls on to Gloam's Solana endpoints for signed-in
 * users. Gloam answers servers but refuses pages on other sites, so a browser
 * app needs this in between. The routes mirror Gloam's paths, which lets the
 * SDK use the API origin as its `baseUrl` unchanged.
 *
 * Nothing here can spend: proof requests arrive encrypted to the prover's
 * enclave, and relayed transactions are already signed by the private account.
 */
@Controller('solana')
export class SolanaForwardController {
  constructor(
    private readonly auth: PrivyWalletAuth,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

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

  private async forward(
    route: ForwardRoute,
    subPath: string,
    req: Request,
    res: Response,
  ) {
    // 404, not 503: a relay caller treats a 5xx as "may have been sent".
    if (!this.env.PRIVATE_BALANCE_ENABLED) throw new NotFoundException();
    await this.auth.requireSession(req.headers.authorization);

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
      if (route === 'rpc') assertAllowedRpc(body);
    } catch (error) {
      if (error instanceof ForwardRefused)
        throw new HttpException(error.message, error.status);
      throw error;
    }

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(target, {
        method: req.method,
        headers: forwardHeaders(req.headers),
        body: req.method === 'POST' ? new Uint8Array(body ?? []) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      });
    } catch {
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
