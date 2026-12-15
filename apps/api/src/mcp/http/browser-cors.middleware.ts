import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';

interface BrowserCorsPolicy {
  allowHeaders: string;
  credentials: boolean;
}

/**
 * Browser routes called only by the Oren app: any other Origin is refused
 * with 403, the app's origin gets CORS headers, and preflights end here with
 * 204. The global CORS handler skips these paths (see `mcpOwnsCors`).
 */
abstract class BrowserCorsMiddleware implements NestMiddleware {
  protected abstract readonly policy: BrowserCorsPolicy;

  constructor(@Inject(MCP_OAUTH_RUNTIME) private readonly oauth: McpOAuth) {}

  use(req: Request, res: Response, next: NextFunction) {
    if (!this.oauth) return next();
    const { appOrigin } = this.oauth;
    const origin = req.headers.origin;
    if (origin && origin !== appOrigin) return res.sendStatus(403);
    if (origin === appOrigin) {
      res.setHeader('Access-Control-Allow-Origin', appOrigin);
      if (this.policy.credentials)
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', this.policy.allowHeaders);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  }
}

/** /mcp/delegation and /oauth/connections. */
@Injectable()
export class GrantSettingsCorsMiddleware extends BrowserCorsMiddleware {
  protected readonly policy = {
    allowHeaders: 'Authorization, Content-Type',
    credentials: false,
  };
}

/** /mcp/intents: reads and approval binding send no body. */
@Injectable()
export class IntentReviewCorsMiddleware extends BrowserCorsMiddleware {
  protected readonly policy = {
    allowHeaders: 'Authorization',
    credentials: false,
  };
}

/** /oauth/interaction: the consent page, which also sends the OAuth cookie. */
@Injectable()
export class ConsentCorsMiddleware extends BrowserCorsMiddleware {
  protected readonly policy = {
    allowHeaders:
      'Authorization, Content-Type, X-Oren-Trade-Execute-Consent, X-Oren-Delegation-Id, X-Oren-Native-Client-Consent, X-Oren-Attribution, X-Oren-Consent-Decision',
    credentials: true,
  };
}
