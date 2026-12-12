import { NotFoundException } from '@nestjs/common';
import { isPublicRoute } from '../auth/auth-session.testing';
import type { AppEnv } from '../config/env.schema';
import type { MarketBenchmark } from './market-benchmark';
import type { MarketBenchmarkReport } from './market-benchmark.report';
import { PaperController } from './paper.controller';
import type { PaperService } from './paper.service';
import {
  PreviewBenchmark,
  PreviewBenchmarkController,
} from './preview-benchmark';

describe('paper routes and the session guard', () => {
  it('serves the fixture report without a session and the user runs only with one', () => {
    expect(isPublicRoute(PreviewBenchmarkController.prototype, 'report')).toBe(
      true,
    );
    for (const method of ['list', 'start', 'activity', 'active'])
      expect(isPublicRoute(PaperController.prototype, method)).toBe(false);
  });

  it('hides the fixture report outside the PR 142 preview', async () => {
    const benchmark = new PreviewBenchmark(
      { DEPLOYMENT_ENV: 'production', PREVIEW_PR_NUMBER: null } as AppEnv,
      {} as PaperService,
      {} as MarketBenchmark,
      {} as MarketBenchmarkReport,
    );
    await expect(benchmark.report()).rejects.toBeInstanceOf(NotFoundException);
  });
});
