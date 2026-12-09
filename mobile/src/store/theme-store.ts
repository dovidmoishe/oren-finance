import { create } from 'zustand'
import { Uniwind } from 'uniwind'
import { readThemePreference, writeThemePreference } from '@/services/preferences-service'
import type { ThemePreference } from '@/types'

interface ThemeState {
  preference: ThemePreference
  hydrate: () => void
  setPreference: (preference: ThemePreference) => void
}

/** Light by default; dark and system are opt-in from Settings. */
export const useThemeStore = create<ThemeState>((set) => ({
  preference: 'light',
  hydrate() {
    const preference = readThemePreference()
    Uniwind.setTheme(preference)
    set({ preference })
  },
  setPreference(preference) {
    writeThemePreference(preference)
    Uniwind.setTheme(preference)
    set({ preference })
  },
}))
