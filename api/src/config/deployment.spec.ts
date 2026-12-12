import { ScheduledJobs } from '../common/jobs/scheduled-jobs';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import {
  deploymentCapabilities,
  assertFinancialExecutionEnabled,
} from './deployment';
import { PreviewGuard } from '../common/preview.guard';
import { ExecutionService } from '../execution/execution.service';
import { ApprovalService } from '../execution/approval.service';
import { VaultService } from '../vault/vault.service';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { AlchemyClient } from '../alchemy/alchemy.client';
import { VolumeWorker } from '../analytics/volume.worker';
import { LimitOrderFillPoller } from '../execution/limit-order-fill.poller';
import { DuneSyncService } from '../analytics/dune-sync.service';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import type { ArgumentsHost } from '@nestjs/common';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const preview = {
  DEPLOYMENT_ENV: 'preview',
  PREVIEW_PR_NUMBER: '42',
  COMMIT_SHA: 'a'.repeat(40),
};
describe('preview capabilities', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });
  it('keeps production behavior and validates preview metadata', () => {
    expect(deploymentCapabilities({ NODE_ENV: 'production' })).toMatchObject({
      financialExecution: true,
      backgroundWorkers: true,
    });
    expect(deploymentCapabilities(preview)).toMatchObject({
      environment: 'preview',
      prNumber: 42,
      financialExecution: false,
      backgroundWorkers: false,
    });
    expect(() => deploymentCapabilities({ DEPLOYMENT_ENV: 'typo' })).toThrow();
    expect(() =>
      deploymentCapabilities({ ...preview, COMMIT_SHA: 'short' }),
    ).toThrow();
    expect(() =>
      deploymentCapabilities({ ...preview, PREVIEW_PR_NUMBER: '0' }),
    ).toThrow();
    expect(() => assertFinancialExecutionEnabled(preview)).toThrow(
      ForbiddenException,
    );
  });
  it('allows saving the chat model, which moves no money', () => {
    const guard = new PreviewGuard(preview);
    const context = (method: string, path: string) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ method, path }) }),
        getHandler: () => () => undefined,
        getClass: () => class {},
      }) as unknown as ExecutionContext;
    expect(guard.canActivate(context('PUT', '/api/me/agent-model'))).toBe(true);
    expect(guard.canActivate(context('GET', '/api/agent/models'))).toBe(true);
    for (const [method, path] of [
      ['POST', '/api/me/agent-model'],
      ['PUT', '/api/me/agent-model/../../execution/prepare'],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
  });

  it('allows research but rejects new write routes and authorization requests', () => {
    const guard = new PreviewGuard(preview);
    const context = (method: string, path: string) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ method, path }) }),
        getHandler: () => () => undefined,
        getClass: () => class {},
      }) as unknown as ExecutionContext;
    for (const path of [
      '/api/stocks',
      '/api/portfolio/wallet/funding',
      '/api/environment',
    ])
      expect(guard.canActivate(context('GET', path))).toBe(true);
    expect(
      guard.canActivate(context('POST', '/api/agent/message/stream')),
    ).toBe(true);
    expect(guard.canActivate(context('POST', '/api/feedback'))).toBe(true);
    for (const path of [
      '/api/waitlist',
      '/api/waitlist/confirm',
      '/api/waitlist/unsubscribe/abc.def',
    ])
      expect(guard.canActivate(context('POST', path))).toBe(true);
    expect(guard.canActivate(context('POST', '/api/wrapped'))).toBe(true);
    for (const method of ['PATCH', 'DELETE'])
      expect(
        guard.canActivate(context(method, '/api/wrapped/abcdefghijkl')),
      ).toBe(true);
    for (const [method, path] of [
      ['POST', '/api/wrapped/abcdefghijkl'],
      ['PATCH', '/api/wrapped/me'],
      ['DELETE', '/api/wrapped/../portfolio'],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
    const run = '/api/me/strategy-runs/00000000-0000-4000-8000-000000000000';
    for (const [method, path] of [
      ['POST', '/api/me/strategy-runs'],
      ['POST', `${run}/pause`],
      ['POST', `${run}/resume`],
      ['POST', `${run}/end`],
      ['PUT', `${run}/params`],
      ['PUT', `${run}/limits`],
    ])
      expect(guard.canActivate(context(method, path))).toBe(true);
    for (const [method, path] of [
      ['POST', `${run}/live`],
      ['POST', '/api/me/strategy-runs/x/../../execution/prepare'],
      ['PUT', `${run}/grant`],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
    const draft =
      '/api/me/strategy-drafts/00000000-0000-4000-8000-000000000000';
    expect(guard.canActivate(context('GET', draft))).toBe(true);
    expect(guard.canActivate(context('POST', `${draft}/discard`))).toBe(true);
    for (const [method, path] of [
      ['POST', '/api/me/strategy-drafts'],
      ['POST', `${draft}/start`],
      ['POST', '/api/me/strategy-drafts/x/../../execution/discard'],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
    const version =
      '/api/me/strategies/versions/00000000-0000-4000-8000-000000000000';
    expect(guard.canActivate(context('POST', `${version}/tests`))).toBe(true);
    for (const [method, path] of [
      ['PUT', `${version}/tests`],
      ['POST', `${version}/tests/live`],
      ['POST', '/api/me/strategies/versions/x/tests'],
      [
        'POST',
        '/api/me/strategies/versions/x/../../../execution/prepare/tests',
      ],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
    expect(guard.canActivate(context('POST', '/api/x-card'))).toBe(true);
    expect(guard.canActivate(context('POST', '/api/x-card/interests'))).toBe(
      true,
    );
    expect(guard.canActivate(context('POST', '/api/x-card/opt-out'))).toBe(
      true,
    );
    expect(guard.canActivate(context('GET', '/api/x-card/wall'))).toBe(true);
    expect(
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/action')),
    ).toBe(true);
    expect(
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/basket')),
    ).toBe(true);
    for (const path of [
      '/api/x-card/abcdefghijkl/basket/prepare',
      '/api/x-card/../execution/basket/prepare',
      '/api/x-card/short/basket',
      '/api/x-card/opt-out/extra',
      '/api/x-card/opt-out/../../execution/basket/prepare',
    ])
      expect(() => guard.canActivate(context('POST', path))).toThrow(
        ForbiddenException,
      );
    // Cards belong to a handle and can't be deleted from the web, so no delete is let through.
    for (const path of [
      '/api/x-card/abcdefghijkl',
      '/api/x-card/../me',
      '/api/x-card/opt-out',
    ])
      expect(() => guard.canActivate(context('DELETE', path))).toThrow(
        ForbiddenException,
      );
    expect(guard.canActivate(context('POST', '/api/growth/collect'))).toBe(
      true,
    );
    expect(guard.canActivate(context('POST', '/api/admin/auth/session'))).toBe(
      true,
    );
    expect(() =>
      guard.canActivate(context('POST', '/api/admin/imports/aggregates')),
    ).toThrow(ForbiddenException);
    for (const [method, path] of [
      ['POST', '/api/execution/prepare'],
      ['POST', '/api/future-money-endpoint'],
      ['GET', '/api/execution/approvals/id/authorization'],
    ])
      expect(() => guard.canActivate(context(method, path))).toThrow(
        ForbiddenException,
      );
  });
  it('blocks internal execution calls before accessing any dependencies', async () => {
    Object.assign(process.env, preview);
    // Prototype calls have no providers: a missing gate would touch a provider and fail differently.
    for (const [prototype, names] of [
      [
        ExecutionService.prototype,
        [
          'prepare',
          'prepareWithQuote',
          'confirm',
          'prepareBasketPurchase',
          'prepareLimitOrder',
          'confirmLimitOrder',
          'prepareCancelLimitOrder',
          'confirmCancelLimitOrder',
        ],
      ],
      [
        ApprovalService.prototype,
        ['prepare', 'authorizationRequest', 'approve', 'status'],
      ],
      [
        VaultService.prototype,
        ['prepareLock', 'confirmLock', 'prepareUnlock', 'confirmUnlock'],
      ],
      [PrivyWalletAuth.prototype, ['signTransaction']],
    ] as const)
      for (const name of names) {
        const fn = (
          prototype as unknown as Record<
            string,
            (...args: unknown[]) => Promise<unknown>
          >
        )[name];
        await expect(fn.call({}, undefined)).rejects.toMatchObject({
          response: { code: 'PREVIEW_EXECUTION_DISABLED' },
        });
      }
    await expect(
      AlchemyClient.prototype.call.call({}, 'sendTransaction', []),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('does not start timers or claim jobs in previews', async () => {
    Object.assign(process.env, preview);
    const timer = jest.spyOn(global, 'setInterval');
    try {
      // Any dependency call would throw: a disabled job must touch nothing.
      const untouched = {} as never;
      const jobs = new ScheduledJobs();
      for (const worker of [
        new VolumeWorker(untouched, untouched, untouched, jobs),
        new LimitOrderFillPoller(
          untouched,
          untouched,
          untouched,
          untouched,
          jobs,
        ),
        new DuneSyncService(
          { DUNE_API_KEY: 'key', DUNE_UPLOAD_NAMESPACE: 'oren' } as never,
          untouched,
          jobs,
        ),
      ]) {
        worker.onModuleInit();
        await expect(worker.tick()).resolves.toBe('disabled');
      }
      expect(timer).not.toHaveBeenCalled();
    } finally {
      timer.mockRestore();
    }
  });
  it('preserves the preview error code in the real HTTP error formatter', () => {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => ({ url: '/api/execution/prepare' }),
      }),
    } as unknown as ArgumentsHost;
    try {
      assertFinancialExecutionEnabled(preview);
    } catch (error) {
      new HttpExceptionFilter().catch(error, host);
    }
    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PREVIEW_EXECUTION_DISABLED' }),
    );
  });
});
