import { describe, expect, it } from '@jest/globals'
import { parseAgentMessage } from '../agent-markdown'

// The parser itself is tested in the web app; this checks mobile reaches the shared copy.
describe('shared agent markdown', () => {
  it('parses the blocks the chat renders', () => {
    const blocks = parseAgentMessage('## Apple\n\n- **Up** 2%\n\n| Ticker | Price |\n| --- | ---: |\n| AAPL | $349 |')
    expect(blocks.map((block) => block.type)).toEqual(['heading', 'list', 'table'])
  })
  it('keeps an escaped pipe inside a table cell, as in a link label', () => {
    const [table] = parseAgentMessage(
      '| Item | Source |\n| --- | --- |\n| NVDA | [AI Computing \\| NVIDIA](https://nvidia.com) |',
    )
    expect(table).toMatchObject({
      type: 'table',
      rows: [[[{ text: 'NVDA' }], [{ type: 'link', label: 'AI Computing | NVIDIA' }]]],
    })
  })
})
