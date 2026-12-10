const CLOSED_DETAILS = /:::details\b[ \t]*\n?([\s\S]*?)\n?:::/gi
const OPEN_DETAILS = /:::details\b[\s\S]*$/i

/**
 * The agent puts the raw indicator readout in `:::details ... :::` fences, which the web
 * folds away. Splits a reply into the text to show and the detail lines to fold.
 * A fence still streaming in (opened, not yet closed) is held back until it closes.
 */
export function splitReplyDetails(content: string): { text: string; details: string[] } {
  const details: string[] = []
  const withoutClosed = content.replace(CLOSED_DETAILS, (_match, body: string) => {
    details.push(
      ...body
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
    return ''
  })
  const text = withoutClosed
    .replace(OPEN_DETAILS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, details }
}
