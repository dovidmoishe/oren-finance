import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  assertFinancialExecutionEnabled,
  deploymentCapabilities,
} from '../config/deployment';

/** New mutating endpoints are blocked by default until reviewed for preview use. */
@Injectable()
export class PreviewGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (deploymentCapabilities().financialExecution) return true;
    const request = context
      .switchToHttp()
      .getRequest<{ method: string; path: string }>();
    const path = request.path.replace(/\/+$/, '');
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (/\/execution\/approvals\//.test(path))
        assertFinancialExecutionEnabled();
      return true;
    }
    if (request.method === 'OPTIONS') return true;
    if (request.method === 'PUT' && path === '/api/me/preferences') return true;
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
    // X cards read public posts and store picks; they never move money.
    if (
      (request.method === 'POST' &&
        (path === '/api/x-card' ||
          path === '/api/x-card/interests' ||
          /^\/api\/x-card\/[\w-]{12}\/action$/.test(path))) ||
      (request.method === 'DELETE' && /^\/api\/x-card\/[\w-]{12}$/.test(path))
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
    assertFinancialExecutionEnabled();
    return false;
  }
}
