/** The largest collector number Postgres' `integer` serial can hold. */
const MAX_SERIAL = 2_147_483_647;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;
const PAYLOAD_PATTERN = /^w1:([1-9][0-9]{0,9})$/;

/** The opaque `before` cursor for the wall page after the card numbered `serial`. Pure. */
export function encodeWallCursor(serial: number): string {
  return Buffer.from(`w1:${serial}`, 'utf8').toString('base64url');
}

/**
 * The collector number a `before` cursor names, or undefined when it isn't a cursor
 * this server made: only the exact encoding `encodeWallCursor` gives is accepted. Pure.
 */
export function decodeWallCursor(cursor: string): number | undefined {
  if (!CURSOR_PATTERN.test(cursor)) return undefined;
  const match = PAYLOAD_PATTERN.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  if (!match) return undefined;
  const serial = Number(match[1]);
  if (serial > MAX_SERIAL) return undefined;
  // One spelling per cursor: padding, stray bits or other encodings are refused.
  return encodeWallCursor(serial) === cursor ? serial : undefined;
}
