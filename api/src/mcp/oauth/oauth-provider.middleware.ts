import {
  Inject,
  Injectable,
  Logger,
  type NestMiddleware,
} from '@nestjs/common';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { clientIp } from '../../common/rate-limit';
import { mcpRegistrationBody } from '../../mcp-auth/mcp-json-body';
import { requireMcpOfflineConsent } from '../../mcp-auth/offline-consent';
import { mountPathBasedDiscoveryAtIssuer } from '../../mcp-auth/oauth-runtime';
import { createRegistrationRateLimit } from '../../mcp-auth/registration-rate-limit';
import { errorName } from '../http/reply';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';

/**
 * oidc-provider's own endpoints under /oauth (authorize, token, registration,
 * discovery, JWKS, revocation), mounted with an Express router so the
 * provider sees the /oauth mount it expects. It reads raw bodies itself, so
 * the app's body parsers skip /oauth. Two Oren rules run first: dynamic
 * registration is rate limited and parsed with a small limit, and an
 * offline_access authorization request always asks for consent.
 */
@Injectable()
export class OAuthProviderMiddleware implements NestMiddleware {
  private readonly router?: Router;

  constructor(@Inject(MCP_OAUTH_RUNTIME) oauth: McpOAuth) {
    if (!oauth) return;
    const registrationRetryAfter = createRegistrationRateLimit();
    const router = Router();
    router.post(
      '/oauth/reg',
      (req: Request, res: Response, next: NextFunction) => {
        const retryAfter = registrationRetryAfter(clientIp(req));
        if (!retryAfter) return next();
        res.setHeader('Retry-After', String(retryAfter));
        res.sendStatus(429);
      },
      mcpRegistrationBody,
    );
    router.get('/oauth/auth', requireMcpOfflineConsent);
    router.use('/oauth', oauth.provider.callback());
    this.router = router;
  }

  use(req: Request, res: Response, next: NextFunction) {
    if (!this.router) return next();
    this.router(req, res, next);
  }
}

/** RFC 8414 path-based discovery: /.well-known/oauth-authorization-server/oauth. */
@Injectable()
export class OAuthDiscoveryMiddleware implements NestMiddleware {
  private readonly logger = new Logger(OAuthDiscoveryMiddleware.name);
  private readonly handle?: (req: Request, res: Response) => Promise<void>;

  constructor(@Inject(MCP_OAUTH_RUNTIME) oauth: McpOAuth) {
    this.handle = oauth?.provider.callback();
  }

  use(req: Request, res: Response, next: NextFunction) {
    const handle = this.handle;
    if (!handle) return next();
    mountPathBasedDiscoveryAtIssuer(req);
    void handle(req, res).catch((error: unknown) => {
      this.logger.error({
        msg: 'OAuth discovery failed',
        error: errorName(error),
      });
      if (!res.headersSent) res.sendStatus(500);
    });
  }
}
