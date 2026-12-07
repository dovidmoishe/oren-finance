/**
 * Text for a scalar read from loosely typed JSON (stored snapshots, tool
 * payloads). Objects and arrays give undefined rather than "[object Object]".
 */
export function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  )
    return String(value);
  return undefined;
}
