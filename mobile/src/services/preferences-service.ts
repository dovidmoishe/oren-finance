import { readJson, writeJson } from './storage'
import type { AgentRecentThread, ThemePreference } from '@/types'

const THEME_KEY = 'oren-theme-v1'
const RECENTS_KEY = 'oren-agent-recents-v1'

export function readThemePreference(): ThemePreference {
  return readJson<ThemePreference>(THEME_KEY) ?? 'light'
}

export function writeThemePreference(theme: ThemePreference) {
  writeJson(THEME_KEY, theme)
}

export function readRecentThreads(walletAddress: string): AgentRecentThread[] {
  return readJson<AgentRecentThread[]>(`${RECENTS_KEY}:${walletAddress}`) ?? []
}

export function writeRecentThreads(walletAddress: string, threads: AgentRecentThread[]) {
  writeJson(`${RECENTS_KEY}:${walletAddress}`, threads)
}
