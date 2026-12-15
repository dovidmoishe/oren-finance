const CHAR_WIDTH = 7.2
const CELL_PADDING = 24
const MIN_COLUMN = 56
const MAX_COLUMN = 200

/**
 * React Native tables have no auto layout, so each column is sized from its longest cell:
 * about one character width per letter plus padding, kept between a narrow and a wide limit.
 * Wide tables scroll sideways instead of squeezing.
 */
export function columnWidths(header: string[], rows: string[][]): number[] {
  return header.map((title, column) => {
    const longest = Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length))
    return Math.round(Math.min(MAX_COLUMN, Math.max(MIN_COLUMN, longest * CHAR_WIDTH + CELL_PADDING)))
  })
}

/** Above these, a grid gets too tall and narrow to read on a phone. */
const GRID_MAX_COLUMNS = 4
const GRID_MAX_CELL = 28

/**
 * A compact table (a few short values, like tickers and prices) stays a grid. One with
 * sentences in its cells stacks instead: each row becomes a card titled by its first cell,
 * with the other columns as label and value pairs.
 */
export function tableShape(header: string[], rows: string[][]): 'grid' | 'stacked' {
  if (header.length > GRID_MAX_COLUMNS) return 'stacked'
  const cells = [...header, ...rows.flat()]
  return cells.every((cell) => cell.length <= GRID_MAX_CELL) ? 'grid' : 'stacked'
}
