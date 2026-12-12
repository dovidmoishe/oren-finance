import type { FromWorker, ToWorker, VaultFailure, VaultRequest, VaultResults } from "./protocol";
import { startPrivateBalanceWorker } from "./start-worker";

export class PrivateVaultError extends Error {
  readonly maybeSent?: boolean;
  constructor(failure: VaultFailure) {
    super(failure.message);
    this.name = "PrivateVaultError";
    this.maybeSent = failure.maybeSent;
  }
}

type WorkerLike = {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
};

/** The page's handle on the worker. Holds no key material. */
export class PrivateVaultClient {
  private readonly worker: WorkerLike;
  private next = 1;
  private readonly pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  private closed = false;

  constructor(getToken: () => Promise<string | null>, createWorker: () => WorkerLike = startPrivateBalanceWorker) {
    this.worker = createWorker();
    this.worker.onmessage = (event) => {
      const message = event.data;
      if ("needToken" in message) {
        void getToken()
          .catch(() => null)
          .then((token) => {
            if (!this.closed) this.worker.postMessage({ tokenFor: message.needToken, token });
          });
        return;
      }
      const waiting = this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id);
      if (message.ok) waiting.resolve(message.result as never);
      else waiting.reject(new PrivateVaultError(message.error));
    };
    this.worker.onerror = () => this.fail("Your private balance stopped unexpectedly. Unlock it again.");
  }

  request<T extends VaultRequest["type"]>(
    request: Extract<VaultRequest, { type: T }>,
    transfer: Transferable[] = [],
  ): Promise<VaultResults[T]> {
    if (this.closed) return Promise.reject(new Error("Your private balance is locked."));
    const id = this.next++;
    return new Promise<VaultResults[T]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: never) => void, reject });
      try {
        this.worker.postMessage({ id, request }, transfer);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /** Hands the signature to the worker and drops the page's copy. */
  open(signature: Uint8Array, wallet: string): Promise<VaultResults["open"]> {
    const owned = new Uint8Array(signature);
    signature.fill(0);
    try {
      return this.request({ type: "open", signature: owned, wallet }, [owned.buffer]);
    } finally {
      // postMessage detaches synchronously. Wipe any bytes left after a failed transfer.
      if (owned.byteLength) owned.fill(0);
    }
  }

  /** Ends the worker. Its memory, including the key, goes with it. */
  terminate() {
    if (this.closed) return;
    this.fail("Your private balance is locked.");
  }

  private fail(message: string) {
    this.closed = true;
    this.worker.terminate();
    for (const waiting of this.pending.values()) waiting.reject(new Error(message));
    this.pending.clear();
  }
}
