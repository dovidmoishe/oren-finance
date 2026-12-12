import { describe, expect, it } from '@jest/globals'
import { parseAgentMessage } from '@/lib/agent-markdown'
import { groupBubbles, spansWidth } from '../reply-bubbles'

const shape = (markdown: string) => groupBubbles(parseAgentMessage(markdown)).map((b) => b.map((block) => block.type))

describe('groupBubbles', () => {
  it('gives each paragraph its own bubble', () => {
    expect(shape('Apple is down 1.3% today.\n\nVolume is light.')).toEqual([['paragraph'], ['paragraph']])
  })

  it('keeps a heading with what follows it', () => {
    expect(shape('## Apple\n\nDown 1.3% today.\n\nVolume is light.')).toEqual([['heading', 'paragraph'], ['paragraph']])
  })

  it('keeps a short label line with what follows it, like a heading', () => {
    expect(shape("What's driving it\n\n- No holdings\n- No cash\n\nThat is all.")).toEqual([
      ['paragraph', 'list'],
      ['paragraph'],
    ])
    expect(shape('Observed (from your connected wallet)\n\nTotal value is $0.00.')).toEqual([
      ['paragraph', 'paragraph'],
    ])
  })

  it('keeps a line ending in a colon with its list', () => {
    expect(shape('A few takeaways:\n\n- Growth\n- Margins')).toEqual([['paragraph', 'list']])
    expect(shape('Takeaways.\n\n- Growth')).toEqual([['paragraph'], ['list']])
  })

  it('keeps folded details with the text they explain and drops divider lines', () => {
    expect(shape('NVDA is in a downtrend.\n\n:::details\nRSI: 26\n:::\n\n---\n\nWant a quote?')).toEqual([
      ['paragraph', 'details'],
      ['paragraph'],
    ])
  })
})

describe('spansWidth', () => {
  // Fails if a table or code bubble goes back to hugging its content: on Android its sideways
  // ScrollView then measured thousands of points tall and the reply climbed over the question.
  it('stretches only bubbles that scroll sideways', () => {
    const bubbles = groupBubbles(
      parseAgentMessage(
        'Here is the split.\n\n| Ticker | Weight |\n| --- | --- |\n| SPCX | 54% |\n\n```\nnpm test\n```',
      ),
    )
    expect(bubbles.map(spansWidth)).toEqual([false, true, true])
  })
})
