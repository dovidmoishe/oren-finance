import type { AgentArtifact, AgentDisplayMessage } from '@/types'

export const THINKING = 'Thinking'

/** One question and everything Oren answered to it. The chat renders turns, not loose messages. */
export interface ChatTurn {
  id: string
  question?: AgentDisplayMessage
  replies: AgentDisplayMessage[]
}

export function groupTurns(messages: AgentDisplayMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = []
  for (const message of messages) {
    const current = turns[turns.length - 1]
    if (message.role === 'user' || !current) {
      turns.push({
        id: message.id,
        question: message.role === 'user' ? message : undefined,
        replies: message.role === 'user' ? [] : [message],
      })
    } else {
      current.replies.push(message)
    }
  }
  return turns
}

const TIME_GAP_MS = 15 * 60 * 1000

/** Whether a turn starts after a long enough pause to show the time again. */
export function startsAfterGap(turns: ChatTurn[], index: number) {
  if (index === 0) return true
  const at = (t: ChatTurn) => Date.parse(t.question?.createdAt ?? t.replies[0]?.createdAt ?? '')
  const gap = at(turns[index]) - at(turns[index - 1])
  return !Number.isFinite(gap) || gap > TIME_GAP_MS
}

export interface FollowUp {
  label: string
  prompt: string
}

/** Next steps that fit what the answer showed. Only offers actions the agent can take. */
export function followUpsFor(artifacts: AgentArtifact[]): FollowUp[] {
  const last = artifacts[artifacts.length - 1]
  if (!last) return []
  switch (last.type) {
    case 'stock': {
      const t = last.data.ticker
      return [
        { label: 'Get a quote', prompt: `Buy $25 of ${t}` },
        { label: 'Set an alert', prompt: `Set a price alert on ${t}` },
        { label: 'Latest news', prompt: `What is the latest news on ${t}?` },
      ]
    }
    case 'portfolio':
      return [
        { label: 'What moved today?', prompt: 'Which of my stocks moved the most today, and why?' },
        { label: 'Set alerts', prompt: 'Set price alerts on my biggest holdings' },
      ]
    default:
      return []
  }
}

/**
 * The shimmering line while Oren answers: the step it is running, named by the API ("Reading
 * your portfolio"), else "Thinking" until the first words arrive. Nothing once words are
 * streaming between steps, and nothing when the reply is done.
 */
export function replyStatus(message: AgentDisplayMessage): string | undefined {
  if (!message.streaming) return undefined
  const running = message.activities?.findLast((a) => a.status === 'running')
  // An older API names no steps; a generic line still says something is happening.
  if (running) return running.label ?? 'Working on it'
  return message.content ? undefined : THINKING
}
