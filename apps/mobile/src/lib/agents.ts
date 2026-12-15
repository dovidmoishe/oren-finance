import type { AgentTag } from '@/types'
import type { FindingFacts, FindingStatus, RunStatus, StrategyRunSummary, StrategyRunView } from '@/types/strategies'

/**
 * Agents are the user's paper runs (`/me/strategy-runs`), named and shown as agents. Copy and
 * the pure rules behind the agents screens and chat tagging live here, so they test without mocks.
 */

export const AGENT_STATUS_LABEL: Record<RunStatus, string> = { running: 'Running', held: 'Paused', ended: 'Ended' }

/** The status dot beside an agent's monogram. */
export const AGENT_STATUS_DOT: Record<RunStatus, string> = {
  running: 'bg-positive',
  held: 'bg-warning',
  ended: 'bg-muted',
}

/** The longest name the API keeps, after trimming. */
export const AGENT_NAME_MAX = 40

export const PAPER_FUNDS_LABEL = '$10,000'

/** The first letter of the name, for the monogram avatar. */
export function monogram(name: string) {
  const first = Array.from(name.trim())[0]
  return first ? first.toLocaleUpperCase('en-US') : '?'
}

/** Trimmed, with inner runs of spaces collapsed. Blank resets the agent to its playbook's name. */
export const cleanAgentName = (raw: string) => raw.trim().replace(/\s+/g, ' ')

export function agentNameError(raw: string) {
  return cleanAgentName(raw).length > AGENT_NAME_MAX ? `Keep the name to ${AGENT_NAME_MAX} characters` : null
}

/** The one line under an agent's name: what it last did, else why it is paused, else that it is waiting. */
export function agentLine(run: Pick<StrategyRunSummary, 'latest' | 'holdReasons'>) {
  return run.latest?.explanation || run.holdReasons[0] || 'Waiting for its first check'
}

export const needsYouLabel = (count: number) => `Needs you · ${count}`

/** Agents still working first, newest first; ended ones apart, also newest first. */
export function splitAgents(runs: StrategyRunSummary[]) {
  const newest = (a: StrategyRunSummary, b: StrategyRunSummary) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  return {
    active: runs.filter((r) => r.status !== 'ended').sort(newest),
    ended: runs.filter((r) => r.status === 'ended').sort(newest),
  }
}

/** The agents chat can tag: every one that has not ended. */
export function taggableAgents(runs: StrategyRunSummary[] | undefined): AgentTag[] {
  return splitAgents(runs ?? []).active.map((r) => ({ id: r.id, name: r.name }))
}

/**
 * The new fields of a run summary, read defensively: an older API sends none of them, and a
 * malformed `latest` is treated as no event rather than trusted.
 */
export function normalizeRunSummary(run: StrategyRunSummary): StrategyRunSummary {
  const raw: Record<string, unknown> = { ...run }
  const strategyName = typeof raw.strategyName === 'string' ? raw.strategyName : run.name
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : strategyName
  const openFindings =
    typeof raw.openFindings === 'number' && Number.isFinite(raw.openFindings) ? Math.max(0, raw.openFindings) : 0
  return { ...run, name, strategyName, openFindings, latest: parseLatest(raw.latest) }
}

function parseLatest(value: unknown): StrategyRunSummary['latest'] {
  if (!isRecord(value)) return null
  const { type, explanation, at } = value
  if (typeof type !== 'string' || typeof explanation !== 'string' || typeof at !== 'string') return null
  // The event type is only shown through its explanation, so an unknown one is harmless.
  return { type: type as NonNullable<StrategyRunSummary['latest']>['type'], explanation, at }
}

/** An agent on a chat message, or nothing: older messages carry none, and a bad one is dropped. */
export function parseAgentTag(value: unknown): AgentTag | undefined {
  if (!isRecord(value)) return undefined
  const { id, name } = value
  if (typeof id !== 'string' || !id || typeof name !== 'string' || !name) return undefined
  return { id, name }
}

// ---------------------------------------------------------------------------------------------
// Chat mentions

/** The name being typed after an "@" at the end of the text, or null when there is none. */
export function mentionQuery(text: string): string | null {
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text)
  return match ? match[1] : null
}

/** The text without the "@name" being typed at its end. */
export const stripMention = (text: string) => text.replace(/(^|\s)@[^\s@]*$/, '$1')

/** Agents whose name matches what was typed: names that start with it first. */
export function matchAgents(agents: AgentTag[], query: string): AgentTag[] {
  const q = query.trim().toLocaleLowerCase('en-US')
  if (!q) return agents
  const name = (a: AgentTag) => a.name.toLocaleLowerCase('en-US')
  return [
    ...agents.filter((a) => name(a).startsWith(q)),
    ...agents.filter((a) => !name(a).startsWith(q) && name(a).includes(q)),
  ]
}

// ---------------------------------------------------------------------------------------------
// The agent page's "Now" block

/** Target weights as "60% QQQ and 40% cash", largest first. */
export function holdingPhrase(targets: Record<string, number>) {
  const parts = Object.entries(targets)
    .filter(([, weight]) => weight > 0.0005)
    .sort(([, a], [, b]) => b - a)
    .map(([asset, weight]) => ({ label: asset, pct: Math.round(weight * 100) }))
  if (!parts.length) return null
  const cash = 100 - parts.reduce((sum, p) => sum + p.pct, 0)
  const all = cash > 0 ? [...parts, { label: 'cash', pct: cash }] : parts
  const words = all.map((p) => `${p.pct}% ${p.label}`)
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** One or two plain sentences: what the agent holds, and when it checks next. */
export function nowSentences(
  run: Pick<StrategyRunView, 'status' | 'decision' | 'nextAt' | 'endedAt'>,
  when: (iso: string) => string,
): string[] {
  const holding = run.decision ? holdingPhrase(run.decision.targets) : null
  const first = !run.decision
    ? 'It has not made its first check yet.'
    : holding
      ? `${run.status === 'ended' ? 'It ended holding' : 'It targets'} ${holding}.`
      : `${run.status === 'ended' ? 'It ended' : 'It is'} all in cash.`
  if (run.status === 'ended') return run.endedAt ? [first, `It ended on ${when(run.endedAt)}.`] : [first]
  if (run.status === 'held') return [first, 'It is paused, so it skips its checks until it resumes.']
  return run.nextAt ? [first, `Next check ${when(run.nextAt)}.`] : [first]
}

// ---------------------------------------------------------------------------------------------
// Needs you: the Watcher's and Re-tester's findings (`apps/api/types/strategy-watch.ts`)

/** The change a finding proposes, as far as the app shows it; the server rebuilds it on apply. */
export interface FindingProposal {
  params: { name: string; label: string; from: number | string | null; to: number | string }[]
  limits: { from: string[]; to: string[] } | null
  reason: string
}

export interface RunFinding {
  id: string
  kind: string
  status: FindingStatus
  facts: FindingFacts
  note: string
  /** `template`, or the model that wrote the note. */
  noteModel: string
  proposal: FindingProposal | null
  openedAt: string
}

const STATUSES: readonly FindingStatus[] = ['open', 'dismissed', 'applied', 'resolved']
const isStatus = (v: unknown): v is FindingStatus => STATUSES.some((s) => s === v)

/** `GET …/findings`: every finding that parses; the list fails as a whole if its shape is wrong. */
export function parseFindings(body: unknown): RunFinding[] {
  if (!isRecord(body) || !Array.isArray(body.findings)) throw new Error('Unexpected findings response')
  return body.findings.map(parseFindingValue)
}

/** `POST …/dismiss` and `…/apply`: the finding after the change. */
export function parseFinding(body: unknown): RunFinding {
  if (!isRecord(body)) throw new Error('Unexpected finding response')
  return parseFindingValue(body.finding)
}

function parseFindingValue(value: unknown): RunFinding {
  if (!isRecord(value)) throw new Error('Unexpected finding')
  const { id, kind, status, note, noteModel, openedAt } = value
  if (
    typeof id !== 'string' ||
    typeof kind !== 'string' ||
    typeof note !== 'string' ||
    typeof noteModel !== 'string' ||
    typeof openedAt !== 'string' ||
    !isStatus(status)
  )
    throw new Error('Unexpected finding')
  return {
    id,
    kind,
    status,
    facts: parseFacts(value.facts),
    note,
    noteModel,
    proposal: parseProposal(value.proposal),
    openedAt,
  }
}

function parseFacts(value: unknown): FindingFacts {
  if (!isRecord(value)) return {}
  const out: FindingFacts = {}
  for (const [key, v] of Object.entries(value))
    if (typeof v === 'number' || typeof v === 'string' || v === null) out[key] = v
  return out
}

const isValue = (v: unknown): v is number | string => typeof v === 'number' || typeof v === 'string'
const isLines = (v: unknown): v is string[] => Array.isArray(v) && v.every((line) => typeof line === 'string')

function parseProposal(value: unknown): FindingProposal | null {
  if (!isRecord(value) || !Array.isArray(value.params) || typeof value.reason !== 'string') return null
  const params = value.params.flatMap((p) =>
    isRecord(p) &&
    typeof p.name === 'string' &&
    typeof p.label === 'string' &&
    (p.from === null || isValue(p.from)) &&
    isValue(p.to)
      ? [{ name: p.name, label: p.label, from: p.from, to: p.to }]
      : [],
  )
  const limits =
    isRecord(value.limits) && isLines(value.limits.from) && isLines(value.limits.to)
      ? { from: value.limits.from, to: value.limits.to }
      : null
  return { params, limits, reason: value.reason }
}

/** Plain "from → to" lines for a proposed change: settings first, then each limit that changes. */
export function proposalLines(p: FindingProposal): string[] {
  const params = p.params.map((c) => `${c.label}: ${c.from ?? '—'} → ${c.to}`)
  const limits: string[] = []
  const before = p.limits?.from ?? []
  p.limits?.to.forEach((after, i) => {
    const was = before[i] ?? ''
    if (after === was) return
    const cut = after.indexOf(': ')
    limits.push(cut < 0 ? after : `${after.slice(0, cut)}: ${was.slice(cut + 2)} → ${after.slice(cut + 2)}`)
  })
  return [...params, ...limits]
}

/** The saved test a monthly retest ran, when the finding came from one. */
export const retestId = (f: RunFinding): string | null =>
  f.kind === 'drift' && typeof f.facts.testId === 'string' ? f.facts.testId : null

/** True when a model wrote the note rather than the template. */
export const writtenByModel = (f: RunFinding) => f.noteModel !== 'template'

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// ---------------------------------------------------------------------------------------------
// The agents home: faces, the summary line and the Needs you strip

/**
 * Avatar grounds from the valley paintings (sky, sun, bloom, lavender, meadow, pine), the same in
 * light and dark, so each agent keeps one face. `ink` says whether the letter is dark on it.
 */
export const AGENT_PALETTES = [
  { portrait: 'fox', from: '#fdcda2', to: '#f4bfae', ink: true },
  { portrait: 'bear', from: '#fdd793', to: '#fdcda2', ink: true },
  { portrait: 'rabbit', from: '#afa7ca', to: '#f4bfae', ink: true },
  { portrait: 'frog', from: '#c9d3a0', to: '#fdd793', ink: true },
  { portrait: 'owl', from: '#8e8a3c', to: '#585d35', ink: false },
  { portrait: 'cat', from: '#afa7ca', to: '#7d72a8', ink: false },
] as const

export type AgentPalette = (typeof AGENT_PALETTES)[number]

/** The palette for an agent, from its id so a rename keeps its face. */
export function agentPalette(seed: string): AgentPalette {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return AGENT_PALETTES[hash % AGENT_PALETTES.length]
}

/** "2 running · 1 paused" for the agents still working; null when there are none. */
export function rosterSummary(active: Pick<StrategyRunSummary, 'status'>[]) {
  const running = active.filter((r) => r.status === 'running').length
  const paused = active.filter((r) => r.status === 'held').length
  const parts = [running ? `${running} running` : '', paused ? `${paused} paused` : ''].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** "Pine has 1 thing for you" for the Needs you strip. */
export const needsYouLine = (name: string, count: number) =>
  `${name} has ${count} ${count === 1 ? 'thing' : 'things'} for you`
