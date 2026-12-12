import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { APP_ENV } from '../config/constants';
import {
  assertFinancialExecutionEnabled,
  deploymentCapabilities,
  type DeploymentSource,
} from '../config/deployment';

const PREVIEW_ALLOWED_KEY = 'preview:allowed';

/**
 * Lets a controller run in PR previews. Every use needs a comment or an
 * obvious reason why it cannot move money there. The MCP and OAuth routes
 * use it: they ran outside Nest before and were never preview-gated, and
 * their money paths stay closed in previews because delegated trading is
 * off there and signing goes through the execution module's own check.
 */
export const PreviewAllowed = () => SetMetadata(PREVIEW_ALLOWED_KEY, true);

/** New mutating endpoints are blocked by default until reviewed for preview use. */
@Injectable()
export class PreviewGuard implements CanActivate {
  constructor(
    @Inject(APP_ENV) private readonly env: DeploymentSource,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (deploymentCapabilities(this.env).financialExecution) return true;
    if (
      this.reflector.getAllAndOverride<boolean>(PREVIEW_ALLOWED_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context
      .switchToHttp()
      .getRequest<{ method: string; path: string }>();
    const path = request.path.replace(/\/+$/, '');
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (/\/execution\/approvals\//.test(path))
        assertFinancialExecutionEnabled(this.env);
      return true;
    }
    if (request.method === 'OPTIONS') return true;
    if (request.method === 'PUT' && path === '/api/me/preferences') return true;
    // Saves which chat model to use; it never moves money.
    if (request.method === 'PUT' && path === '/api/me/agent-model') return true;
    if (
      request.method === 'DELETE' &&
      /^\/api\/me\/price-alerts\/[\da-f-]+$/i.test(path)
    )
      return true;
    if (
      request.method === 'POST' &&
      (path === '/api/me/price-alerts' ||
        /^\/api\/notifications\/unsubscribe\/[\w.-]+$/.test(path))
    )
      return true;
    // The waitlist only stores an email; it never moves money.
    if (
      request.method === 'POST' &&
      (path === '/api/waitlist' ||
        path === '/api/waitlist/confirm' ||
        /^\/api\/waitlist\/unsubscribe\/[\w.-]+$/.test(path))
    )
      return true;
    // Wrapped reads a wallet's history and stores counts; it never moves money.
    if (
      (request.method === 'POST' && path === '/api/wrapped') ||
      (['PATCH', 'DELETE'].includes(request.method) &&
        /^\/api\/wrapped\/[\w-]{12}$/.test(path))
    )
      return true;
    // Strategy runs are paper only (the controller fixes mode 'paper'); they never sign or move money.
    // A live mode must not ride on this exception.
    if (
      (request.method === 'POST' &&
        (path === '/api/me/strategy-runs' ||
          /^\/api\/me\/strategy-runs\/[\da-f-]{36}\/(pause|resume|end)$/i.test(
            path,
          ))) ||
      (request.method === 'PUT' &&
        /^\/api\/me\/strategy-runs\/[\da-f-]{36}\/(params|limits)$/i.test(path))
    )
      return true;
    // Discarding a strategy draft only hides its card; drafts are paper only.
    if (
      request.method === 'POST' &&
      /^\/api\/me\/strategy-drafts\/[\da-f-]{36}\/discard$/i.test(path)
    )
      return true;
    // A two-week strategy test replays past prices on paper money; it never signs or moves money.
    if (
      request.method === 'POST' &&
      /^\/api\/me\/strategies\/versions\/[\da-f-]{36}\/tests$/i.test(path)
    )
      return true;
    // X cards read public posts and store picks; they never move money. A card basket
    // is an unsigned proposal held in memory, like /api/execution/basket below. An
    // opt-out only deletes cards and records the handle.
    if (
      request.method === 'POST' &&
      (path === '/api/x-card' ||
        path === '/api/x-card/interests' ||
        path === '/api/x-card/opt-out' ||
        /^\/api\/x-card\/[\w-]{12}\/(action|basket)$/.test(path))
    )
      return true;
    if (request.method === 'POST' && path.startsWith('/api/admin/auth/')) {
      return true;
    }
    if (
      request.method === 'POST' &&
      [
        '/api/agent/message',
        '/api/agent/message/stream',
        '/api/execution/quote',
        '/api/execution/basket',
        '/api/execution/limit-order',
        '/api/feedback',
        '/api/growth/collect',
      ].includes(path)
    )
      return true;
    assertFinancialExecutionEnabled(this.env);
    return false;
  }
}
