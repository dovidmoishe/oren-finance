/**
 * Runs the strategy gates off the API's event loop. A pass takes about a
 * minute of CPU; on the main thread it would stall every request. The thread
 * loads its own sandbox and the cached history once, then gates each source
 * it is sent, one at a time.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type { GateReport } from '../../types/strategies';
import { runGates } from './gates';
import { loadStrategyData } from './history-cache';
import { StrategySandbox } from './sandbox';

export interface GateThreadInput {
  historyDir: string;
  assets: string[];
}
export interface GateThreadRequest {
  id: number;
  source: string;
  variantsTried: number;
}
export type GateThreadReply =
  { id: number; report: GateReport } | { id: number; error: string };

const DAY = 24 * 3600 * 1000;

async function main() {
  const port = parentPort;
  if (!port) throw new Error('gate-thread.worker runs in a worker thread');
  const input = workerData as GateThreadInput; // set by startGateThread
  const sandbox = await StrategySandbox.create();
  const data = loadStrategyData(input.assets, input.historyDir);
  const to = data.lastAt + DAY;
  port.on('message', (req: GateThreadRequest) => {
    try {
      const report = runGates(sandbox, req.source, data, {
        from: Date.parse('2000-01-01'),
        to,
        variantsTried: req.variantsTried,
        sweep: { from: to - 10 * 365.25 * DAY, to },
      });
      port.postMessage({ id: req.id, report } satisfies GateThreadReply);
    } catch (e) {
      port.postMessage({
        id: req.id,
        error: e instanceof Error ? e.message : String(e),
      } satisfies GateThreadReply);
    }
  });
  port.postMessage({ ready: true });
}

void main().catch((e: unknown) => {
  parentPort?.postMessage({
    fatal: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
  });
});
