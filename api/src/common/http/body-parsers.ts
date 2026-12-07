import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { registerMcpJsonBodyParser } from '../../mcp-auth/mcp-json-body';
import { mcpOwnsBody } from '../../mcp/mcp-routes';
import { registerSolanaForwardBody } from '../../private-balance/gloam-forward';

/**
 * The API's request body parsers, in order. Nest's built-in parsers are off
 * (`bodyParser: false`) because they cannot skip paths:
 * - /api/solana forwards raw bodies to Gloam;
 * - /mcp parses JSON only, up to 100kb;
 * - /oauth is parsed by oidc-provider itself (registration has its own limit);
 * - everything else gets the same JSON and form parsers Nest installs.
 * With MCP OAuth off, /mcp and /oauth are ordinary (unknown) routes.
 */
export function registerBodyParsers(app: Express, mcpEnabled: boolean): void {
  registerSolanaForwardBody(app);
  if (mcpEnabled) registerMcpJsonBodyParser(app);
  const json = express.json();
  const form = express.urlencoded({ extended: true });
  app.use(function appBodyParsers(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    if (mcpEnabled && mcpOwnsBody(req.path)) return next();
    json(req, res, (error?: unknown) =>
      error ? next(error) : form(req, res, next),
    );
  });
}
