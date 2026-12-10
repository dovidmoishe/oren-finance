import type { AgentBlock } from '@/lib/agent-markdown'

/**
 * Splits a reply into message bubbles, as Messages shows a long answer as a few short ones.
 * Each paragraph, list, quote, table or code block gets its own bubble, with three joins
 * that keep meaning together: a heading stays with what follows it, a line ending in a
 * colon stays with the list it introduces, and the folded Details stay with the text they
 * explain. Divider lines are dropped, since the gap between bubbles already divides.
 */
export function groupBubbles(blocks: AgentBlock[]): AgentBlock[][] {
  const bubbles: AgentBlock[][] = []
  let joinNext = false
  for (const block of blocks) {
    if (block.type === 'rule') {
      joinNext = false
      continue
    }
    const current = bubbles[bubbles.length - 1]
    const joins =
      current !== undefined &&
      (joinNext || block.type === 'details' || (block.type === 'list' && introducesList(current[current.length - 1])))
    if (joins) current.push(block)
    else bubbles.push([block])
    joinNext = block.type === 'heading'
  }
  return bubbles
}

function introducesList(block: AgentBlock | undefined): boolean {
  if (block?.type !== 'paragraph') return false
  const line = block.lines[block.lines.length - 1] ?? []
  const last = line[line.length - 1]
  return last !== undefined && 'text' in last && last.text.trimEnd().endsWith(':')
}
