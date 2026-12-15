const OPEN = /:::details\b/gi
const CLOSE = /\n?:::(?!details)/

/**
 * The agent puts its raw indicator readout in a `:::details ... :::` fence, which folds away.
 * While a reply streams, a fence can be opened but not yet closed; that tail is held back
 * until it closes, so the raw readout never flashes on screen.
 */
export function holdOpenDetails(content: string): string {
  let lastOpen = -1
  for (const match of content.matchAll(OPEN)) lastOpen = match.index ?? -1
  if (lastOpen < 0) return content
  const after = content.slice(lastOpen + ':::details'.length)
  return CLOSE.test(after) ? content : content.slice(0, lastOpen).trimEnd()
}
