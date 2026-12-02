/**
 * Starts the private balance worker. Kept in its own file so the bundler sees
 * the `new Worker(new URL(...))` expression and emits the worker as a separate
 * chunk, and so tests can swap it out.
 */
export const startPrivateBalanceWorker = () =>
  new Worker(new URL("../../workers/private-balance.worker.ts", import.meta.url), { type: "module" });
