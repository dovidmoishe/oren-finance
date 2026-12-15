import { encode } from 'uqr';

/**
 * A QR code as rows of booleans, two modules to a terminal row: each cell is the module on top
 * and the one below it, drawn with a half block.
 */
export function qrCells(value: string): { top: boolean; bottom: boolean }[][] {
  const { data } = encode(value, { ecc: 'M', border: 2 });
  const rows: { top: boolean; bottom: boolean }[][] = [];
  for (let y = 0; y < data.length; y += 2) {
    rows.push(data[y].map((top, x) => ({ top, bottom: data[y + 1]?.[x] ?? false })));
  }
  return rows;
}
