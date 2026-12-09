/**
 * Runs the strategy gates off the API's event loop. A pass takes minutes of
 * CPU; on the main thread it would stall every request. The gate thread loads
 * its own sandbox and the cached history once, then gates each source it is
 * sent, one at a time. It starts helper threads of this same file that take
 * param sweep settings while it backtests and replays the defaults.
 */
import { availableParallelism } from 'node:os';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import type { GateReport, SweepRow } from '../../types/strategies';
import type { StrategyData } from './engine';
import {
  claimSetting,
  runGates,
  type SweepHelpers,
  type SweepShare,
  sweepRow,
  withDeadline,
} from './gates';
import { loadStrategyData } from './history-cache';
import { StrategySandbox } from './sandbox';

export interface GateThreadInput {
  historyDir: string;
  assets: string[];
  /** Set on helper threads; the gate thread itself leaves it out. */
  helper?: true;
  /** Helper threads to start. Default: one per spare core, at most 3. */
  helpers?: number;
}
export interface GateThreadRequest {
  id: number;
  source: string;
  variantsTried: number;
}
export type GateThreadReply =
  { id: number; report: GateReport } | { id: number; error: string };

interface HelpRequest {
  id: number;
  source: string;
  share: SweepShare;
}
type HelpReply =
  | { id: number; index: number; row: SweepRow }
  | { id: number; done: true }
  | { id: number; error: string };

const DAY = 24 * 3600 * 1000;
const MAX_HELPERS = 3;

const errorText = (e: unknown) =>
  e instanceof Error ? `${e.name}: ${e.message}` : String(e);

/** A helper backtests sweep settings until none are left, posting each row as it finishes. */
function serveHelp(
  port: NonNullable<typeof parentPort>,
  sandbox: StrategySandbox,
  data: StrategyData,
) {
  port.on('message', ({ id, source, share }: HelpRequest) => {
    try {
      const strategy = withDeadline(
        sandbox.load(source),
        share.deadlineAt,
        share,
      );
      for (let i = claimSetting(share); i !== null; i = claimSetting(share))
        port.postMessage({
          id,
          index: i,
          row: sweepRow(strategy, share.settings[i], data, share.window),
        } satisfies HelpReply);
      port.postMessage({ id, done: true } satisfies HelpReply);
    } catch (e) {
      port.postMessage({ id, error: errorText(e) } satisfies HelpReply);
    }
  });
}

/** Starts helper threads; a helper that fails to start is left out. */
async function startHelpers(
  input: GateThreadInput,
  file: string,
): Promise<SweepHelpers | undefined> {
  const count =
    input.helpers ??
    Math.max(0, Math.min(MAX_HELPERS, availableParallelism() - 1));
  if (count === 0) return undefined;
  const started = await Promise.allSettled(
    Array.from({ length: count }, () => startHelper(input, file)),
  );
  const workers = started.flatMap((s) =>
    s.status === 'fulfilled' ? [s.value] : [],
  );
  if (!workers.length) return undefined;
  let nextId = 1;
  return {
    help(source, share) {
      const id = nextId++;
      return Promise.all(
        workers.map(
          (w) =>
            new Promise<Map<number, SweepRow>>((resolve, reject) => {
              const rows = new Map<number, SweepRow>();
              const onMessage = (msg: HelpReply) => {
                if (msg.id !== id) return;
                if ('row' in msg) return void rows.set(msg.index, msg.row);
                w.off('message', onMessage);
                w.off('exit', onExit);
                if ('done' in msg) resolve(rows);
                else reject(new Error(msg.error));
              };
              const onExit = (code: number) => {
                w.off('message', onMessage);
                reject(new Error(`sweep thread exited (${code})`));
              };
              w.on('message', onMessage);
              w.once('exit', onExit);
              w.postMessage({ id, source, share } satisfies HelpRequest);
            }),
        ),
      ).then((maps) => new Map(maps.flatMap((m) => [...m])));
    },
  };
}

function startHelper(input: GateThreadInput, file: string): Promise<Worker> {
  const worker = new Worker(file, {
    workerData: { ...input, helper: true } satisfies GateThreadInput,
  });
  return new Promise((resolve, reject) => {
    worker.once('message', (msg: { ready: true } | { fatal: string }) =>
      'ready' in msg ? resolve(worker) : reject(new Error(msg.fatal)),
    );
    worker.once('error', reject);
  });
}

async function main() {
  const port = parentPort;
  if (!port) throw new Error('gate-thread.worker runs in a worker thread');
  const input = workerData as GateThreadInput; // set by startGateThread or a parent gate thread
  const sandbox = await StrategySandbox.create();
  const data = loadStrategyData(input.assets, input.historyDir);
  if (input.helper) {
    serveHelp(port, sandbox, data);
    port.postMessage({ ready: true });
    return;
  }
  const helpers = await startHelpers(input, __filename);
  const to = data.lastAt + DAY;
  // Requests come one at a time from the author; each awaits its gates before the next.
  port.on('message', (req: GateThreadRequest) => {
    runGates(
      sandbox,
      req.source,
      data,
      {
        from: Date.parse('2000-01-01'),
        to,
        variantsTried: req.variantsTried,
        sweep: { from: to - 10 * 365.25 * DAY, to },
      },
      helpers,
    ).then(
      (report) =>
        port.postMessage({ id: req.id, report } satisfies GateThreadReply),
      (e: unknown) =>
        port.postMessage({
          id: req.id,
          error: e instanceof Error ? e.message : String(e),
        } satisfies GateThreadReply),
    );
  });
  port.postMessage({ ready: true });
}

void main().catch((e: unknown) => {
  parentPort?.postMessage({ fatal: errorText(e) });
});
