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
