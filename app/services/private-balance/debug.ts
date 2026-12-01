/**
 * Unlock timings are written to the console only when this device opts in:
 * run `localStorage.setItem("oren.debug.privateBalance", "1")` in the console,
 * and remove the item to stop. Off for everyone else. The lines hold step
 * durations and request paths only, never amounts, addresses or tokens.
 */
export function privateBalanceDebug(): boolean {
  try {
    return window.localStorage.getItem("oren.debug.privateBalance") === "1";
  } catch {
    return false;
  }
}
