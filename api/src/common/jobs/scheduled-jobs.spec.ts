import { Logger } from '@nestjs/common';
import { ScheduledJobs } from './scheduled-jobs';

const PREVIEW_ENV = {
  DEPLOYMENT_ENV: 'preview',
  PREVIEW_PR_NUMBER: '7',
  COMMIT_SHA: 'a'.repeat(40),
};

describe('ScheduledJobs', () => {
  let error: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    error = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('skips a pass while the previous one is still running', async () => {
    const jobs = new ScheduledJobs();
    let release!: () => void;
    const run = jest.fn(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const job = jobs.register({ name: 'slow', intervalMs: 1_000, run });

    const first = job.run();
    await expect(job.run()).resolves.toBe('busy');
    expect(run).toHaveBeenCalledTimes(1);
    expect(jobs.status()[0].running).toBe(true);
    release();
    await expect(first).resolves.toBe('ok');
    // Once the pass ends, the next one runs again.
    const second = job.run();
    release();
    await expect(second).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not run or schedule while disabled', async () => {
    const jobs = new ScheduledJobs();
    const run = jest.fn(() => Promise.resolve());
    const interval = jest.spyOn(global, 'setInterval');
    const job = jobs.register({
      name: 'keyless',
      intervalMs: 1_000,
      firstRunAfterMs: 0,
      enabled: () => false,
      run,
    });
    expect(job.start()).toBe(false);
    await expect(job.run()).resolves.toBe('disabled');
    expect(run).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('Job disabled: job=keyless');
  });

  it('stays off in previews, where background workers are disabled', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, PREVIEW_ENV);
    try {
      const run = jest.fn(() => Promise.resolve());
      const job = new ScheduledJobs().register({
        name: 'preview',
        intervalMs: 1_000,
        run,
      });
      expect(job.start()).toBe(false);
      await expect(job.run()).resolves.toBe('disabled');
      expect(run).not.toHaveBeenCalled();
    } finally {
      process.env = saved;
    }
  });

  it('runs a paper job that opts into previews, and only there', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, PREVIEW_ENV);
    try {
      const run = jest.fn(() => Promise.resolve());
      const jobs = new ScheduledJobs();
      const job = jobs.register({
        name: 'preview-paper',
        intervalMs: 1_000,
        runInPreview: true,
        run,
      });
      await expect(job.run()).resolves.toBe('ok');
      const off = jobs.register({
        name: 'preview-paper-off',
        intervalMs: 1_000,
        runInPreview: true,
        enabled: () => false,
        run,
      });
      await expect(off.run()).resolves.toBe('disabled');
      expect(run).toHaveBeenCalledTimes(1);
      jobs.onModuleDestroy();
    } finally {
      process.env = saved;
    }
  });

  it('logs a failure with the job name and error class, never the message, and keeps going', async () => {
    const jobs = new ScheduledJobs();
    class UpstreamDown extends Error {
      name = 'UpstreamDown';
    }
    const run = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new UpstreamDown('postgres://user:secret@host'))
      .mockResolvedValueOnce(undefined);
    const job = jobs.register({ name: 'flaky', intervalMs: 1_000, run });

    await expect(job.run()).resolves.toBe('failed');
    const [message] = error.mock.calls[0] as [string];
    expect(message).toMatch(
      /^Job failed: job=flaky durationMs=\d+ error=UpstreamDown consecutiveFailures=1$/,
    );
    expect(message).not.toContain('secret');
    expect(jobs.status()[0]).toMatchObject({
      lastError: 'UpstreamDown',
      lastSuccessAt: null,
      consecutiveFailures: 1,
    });

    await expect(job.run()).resolves.toBe('ok');
    expect(jobs.status()[0].lastSuccessAt).toEqual(expect.any(String));
    expect(jobs.status()[0].consecutiveFailures).toBe(0);
  });

  it('runs on its interval, first run included, and stops on shutdown', async () => {
    jest.useFakeTimers();
    const jobs = new ScheduledJobs();
    const run = jest.fn(() => Promise.resolve());
    const job = jobs.register({
      name: 'ticker',
      intervalMs: 1_000,
      firstRunAfterMs: 0,
      run,
    });
    expect(job.start()).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(4);
    expect(jobs.status()[0].scheduled).toBe(true);

    jobs.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(4);
    expect(jobs.status()[0].scheduled).toBe(false);
  });

  it('reads an adaptive interval after each run', async () => {
    jest.useFakeTimers();
    const jobs = new ScheduledJobs();
    let ready = false;
    const run = jest.fn(() => {
      ready = true;
      return Promise.resolve();
    });
    jobs
      .register({
        name: 'adaptive',
        intervalMs: () => (ready ? 10_000 : 1_000),
        firstRunAfterMs: 0,
        run,
      })
      .start();
    await jest.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(9_000);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    jobs.onModuleDestroy();
  });

  it('refuses two jobs with the same name', () => {
    const jobs = new ScheduledJobs();
    const definition = {
      name: 'twice',
      intervalMs: 1_000,
      run: () => Promise.resolve(),
    };
    jobs.register(definition);
    expect(() => jobs.register(definition)).toThrow('twice');
  });
});
