import { Appearance } from 'react-native'
import { create } from 'zustand'
import { Uniwind } from 'uniwind'
import { readThemePreference, writeThemePreference } from '@/services/preferences-service'
import type { ThemePreference } from '@/types'

interface ThemeState {
  preference: ThemePreference
  hydrate: () => void
  setPreference: (preference: ThemePreference) => void
}

/**
 * The native appearance for a preference. iOS draws the status bar, keyboard and alerts from
 * it, so without this a phone in dark mode shows light status bar text over Oren's light theme.
 */
export const nativeScheme = (preference: ThemePreference) => (preference === 'system' ? 'unspecified' : preference)

function apply(preference: ThemePreference) {
  Uniwind.setTheme(preference)
  Appearance.setColorScheme(nativeScheme(preference))
}

/** Light by default; dark and system are opt-in from Settings. */
export const useThemeStore = create<ThemeState>((set) => ({
  preference: 'light',
  hydrate() {
    const preference = readThemePreference()
    apply(preference)
    set({ preference })
  },
  setPreference(preference) {
    writeThemePreference(preference)
    apply(preference)
    set({ preference })
  },
}))
