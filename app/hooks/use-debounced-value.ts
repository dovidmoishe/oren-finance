"use client";

import { useEffect, useState } from "react";

/** `value` once it has stopped changing for `delayMs`; an empty string applies at once. */
export function useDebouncedValue(value: string, delayMs: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), value ? delayMs : 0);
    return () => window.clearTimeout(timeout);
  }, [delayMs, value]);
  return debounced;
}
