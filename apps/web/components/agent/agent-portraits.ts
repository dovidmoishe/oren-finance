/**
 * Avatar grounds from the valley paintings (sky, sun, bloom, lavender, meadow, pine), the same in
 * light and dark, so each agent keeps one face. `ink` says whether the portrait is dark on it.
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

// Pixel portraits share a 16-unit grid. Cutouts keep eyes and markings legible at chat size.
export const portraits = {
  fox: 'M1 2h3v2h2v2h4V4h2V2h3v7h-2v2h-2v2H9v2H7v-2H5v-2H3V9H1z M4 7v2h2V7z M10 7v2h2V7z',
  bear: 'M1 3h4v2h6V3h4v4h-1v5h-2v2H4v-2H2V7H1z M4 7v2h2V7z M10 7v2h2V7z M7 10v2h2v-2z',
  rabbit: 'M3 0h3v3h1v3h2V3h1V0h3v6h-1v1h2v5h-2v2H4v-2H2V7h2V6H3z M5 8v2h2V8z M9 8v2h2V8z',
  frog: 'M2 3h4v2h4V3h4v4h1v5h-2v2H3v-2H1V7h1z M3 4v2h2V4z M11 4v2h2V4z M4 9v2h8V9h-1v1H5V9z',
  owl: 'M2 2h2v2h8V2h2v9h-2v2h-2v1H6v-1H4v-2H2z M3 6v3h4V6z M9 6v3h4V6z M7 10v2h2v-2z',
  cat: 'M2 1h2v2h2v2h4V3h2V1h2v12h-2v1H4v-1H2z M4 7v2h3V7z M9 7v2h3V7z M7 10v1h2v-1z',
} satisfies Record<AgentPalette['portrait'], string>
