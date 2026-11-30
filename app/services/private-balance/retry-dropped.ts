/**
 * How many times a send is attempted when Solana keeps dropping it. The Gloam
 * SDK (0.10.1 and later) already rebroadcasts while waiting and rebuilds a
 * dropped send once by itself, so one more attempt here is a last resort.
 */
export const DROPPED_ATTEMPTS = 2;

/**
 * Runs `send` again when Solana dropped the previous attempt: its blockhash
 * expired before any validator saw it, so nothing moved and a fresh build is
 * safe. Every other outcome, including "failed" (it landed and reverted) and a
 * relay error that may have gone out, is returned or thrown unchanged.
 */
export async function retryDropped<T>(send: () => Promise<T>, attempts = DROPPED_ATTEMPTS): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      const dropped = (error as { name?: unknown; state?: unknown } | null)?.name === "SolanaTxError" &&
        (error as { state?: unknown }).state === "dropped";
      if (!dropped || attempt >= attempts) throw error;
    }
  }
}
