/**
 * The web app's parser for the agent's markdown, shared so both clients format replies the same way.
 * It is pure TypeScript with no imports beyond its own folder; Metro watches that folder (metro.config.js).
 */
export {
  parseAgentMessage,
  parseInlines,
  type AgentBlock,
  type AgentInline,
  type AgentListItem,
  type TableAlign,
} from '../../../web/components/agent/agent-markdown'
export { inlineText } from '../../../web/components/agent/agent-inline'
