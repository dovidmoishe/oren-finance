import { inlineText, type AgentBlock } from '@/lib/agent-markdown'

/**
 * Splits a reply into message bubbles, as Messages shows a long answer as a few short ones.
 * Each paragraph, list, quote, table or code block gets its own bubble, with joins that
 * keep meaning together: a heading, or a short label line written like one ("What's driving
 * it"), stays with what follows it; a line ending in a colon stays with the list it
 * introduces; and the folded Details stay with the text they explain. Divider lines are dropped, since the gap between bubbles already divides.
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
    joinNext = block.type === 'heading' || isLabel(block)
  }
  return bubbles
}

function introducesList(block: AgentBlock | undefined): boolean {
  if (block?.type !== 'paragraph') return false
  const line = block.lines[block.lines.length - 1] ?? []
  const last = line[line.length - 1]
  return last !== undefined && 'text' in last && last.text.trimEnd().endsWith(':')
}

/** The longest one-line paragraph still read as a label rather than a sentence. */
const LABEL_MAX = 60

/** A short single line with no closing punctuation, which the agent uses as a heading. */
export function isLabel(block: AgentBlock): boolean {
  if (block.type !== 'paragraph' || block.lines.length !== 1) return false
  const text = inlineText(block.lines[0]).trim()
  return text.length > 0 && text.length <= LABEL_MAX && !/[.!?:;,]$/.test(text)
}

/**
 * Whether a bubble holds a block that scrolls sideways (a table or code). Such a bubble spans
 * the reply's width: a sideways ScrollView in a bubble sized to its content is measured far
 * too tall on Android, and the extra height pushed the reply up over the question.
 */
export function spansWidth(bubble: AgentBlock[]): boolean {
  return bubble.some((block) => block.type === 'table' || block.type === 'code')
}
