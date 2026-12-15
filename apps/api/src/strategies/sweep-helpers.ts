import type { Worker } from 'node:worker_threads';
import type { SweepRow } from '../../types/strategies';
import type { SweepHelpers, SweepShare } from './sweep';

export interface HelpRequest {
  id: number;
  source: string;
  share: SweepShare;
}
export type HelpReply =
  | { id: number; index: number; row: SweepRow }
  | { id: number; done: true }
  | { id: number; error: string };

/** The part of a Worker the pool uses, so tests can stand in for one. */
export type HelperThread = Pick<Worker, 'on' | 'off' | 'once' | 'postMessage'>;

/**
 * Sweep helpers over started threads. A thread that exits leaves the pool at
 * once: an exited worker never replies, so asking it again would hang the
 * next gate run. With no helpers left, this thread runs the whole sweep.
 */
export function helperPool(threads: HelperThread[]): SweepHelpers {
  const live = new Set(threads);
  for (const w of threads) w.once('exit', () => live.delete(w));
  let nextId = 1;
  return {
    help(source, share) {
      const id = nextId++;
      return Promise.all(
        [...live].map(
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
