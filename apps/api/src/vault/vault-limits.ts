/**
 * Mirrors MAX_LOCK_SECONDS in program/programs/program/src/lib.rs: ten years,
 * counting every year as a leap year. The program rejects a later unlock time.
 */
export const MAX_LOCK_SECONDS = 10 * 366 * 24 * 60 * 60;

/**
 * The API's bound is one day tighter, so a lock prepared now still passes the
 * program's check when it lands, even if the chain clock runs a little behind.
 */
export const MAX_LOCK_MS = (MAX_LOCK_SECONDS - 24 * 60 * 60) * 1000;

export const UNLOCK_TOO_FAR_MESSAGE =
  'unlockAt must be within 10 years from now';

/** Latest unlock time a lock prepared at `now` may ask for. */
export function latestUnlockAt(now = Date.now()) {
  return new Date(now + MAX_LOCK_MS);
}
