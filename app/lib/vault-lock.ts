import { MAX_VAULT_LOCK_YEARS } from "./constants";

const DAY_MS = 86_400_000;

export type UnlockDateProblem = "missing" | "notFuture" | "tooFar";

/** Unlock dates are calendar days at 00:00 UTC, as the date input gives them. */
export function unlockDateToInstant(date: string) {
  return new Date(`${date}T00:00:00.000Z`);
}

/** The earliest date the form offers: tomorrow, in UTC. */
export function minimumUnlockDate(now = Date.now()) {
  return new Date(now + DAY_MS).toISOString().slice(0, 10);
}

/** The latest date the vault program accepts: ten calendar years from today, in UTC. */
export function maximumUnlockDate(now = Date.now()) {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() + MAX_VAULT_LOCK_YEARS);
  return date.toISOString().slice(0, 10);
}

export function unlockDateProblem(date: string, now = Date.now()): UnlockDateProblem | undefined {
  if (!date) return "missing";
  const unlockAt = unlockDateToInstant(date);
  if (Number.isNaN(unlockAt.getTime()) || unlockAt.getTime() <= now) return "notFuture";
  if (date > maximumUnlockDate(now)) return "tooFar";
  return undefined;
}
