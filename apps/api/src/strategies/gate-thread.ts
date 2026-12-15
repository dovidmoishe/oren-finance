import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { GateReport } from '../../types/strategies';
import type {
  GateThreadInput,
  GateThreadReply,
  GateThreadRequest,
} from './gate-thread.worker';

/** The gate thread could not start or died; the draft fails with this. */
export class GateThreadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GateThreadError';
  }
}

/** Async gates for one draft, run in a worker thread. */
export interface GateThread {
  run(source: string, variantsTried: number): Promise<GateReport>;
  close(): Promise<void>;
}

function workerEntry(): { file: string; execArgv: string[] } {
  const js = join(__dirname, 'gate-thread.worker.js');
  if (existsSync(js)) return { file: js, execArgv: [] };
  // Tests and ts scripts run from source; tsx (a dev dependency) compiles the thread.
  return {
    file: join(__dirname, 'gate-thread.worker.ts'),
    execArgv: ['--require', 'tsx/cjs'],
  };
}

export function startGateThread(input: GateThreadInput): GateThread {
  const entry = workerEntry();
  const worker = new Worker(entry.file, {
    workerData: input,
    execArgv: entry.execArgv,
  });
  let failure: GateThreadError | null = null;
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (r: GateReport) => void; reject: (e: Error) => void }
  >();
  const failAll = (e: GateThreadError) => {
    failure ??= e;
    for (const p of pending.values()) p.reject(failure);
    pending.clear();
  };
  const ready = new Promise<void>((resolve, reject) => {
    worker.on(
      'message',
      (msg: GateThreadReply | { ready: true } | { fatal: string }) => {
        if ('ready' in msg) return resolve();
        if ('fatal' in msg) {
          const e = new GateThreadError(msg.fatal);
          failAll(e);
          return reject(e);
        }
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        if ('report' in msg) p.resolve(msg.report);
        else p.reject(new GateThreadError(msg.error));
      },
    );
    worker.on('error', (e: Error) => {
      const err = new GateThreadError(e.message);
      failAll(err);
      reject(err);
    });
    worker.on('exit', (code) => {
      const err = new GateThreadError(`gate thread exited (${code})`);
      failAll(err);
      reject(err);
    });
  });
  // A rejected `ready` is reported through `run`; keep it from being unhandled.
  ready.catch(() => undefined);

  return {
    async run(source, variantsTried) {
      await ready;
      if (failure) throw failure;
      const id = nextId++;
      return new Promise<GateReport>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({
          id,
          source,
          variantsTried,
        } satisfies GateThreadRequest);
      });
    },
    async close() {
      await worker.terminate();
    },
  };
}
