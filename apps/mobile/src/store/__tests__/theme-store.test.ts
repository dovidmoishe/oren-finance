import { describe, expect, it, jest } from '@jest/globals'

jest.mock('react-native', () => ({ Appearance: { setColorScheme: jest.fn() } }))
jest.mock('uniwind', () => ({ Uniwind: { setTheme: jest.fn() } }))
jest.mock('@/services/preferences-service', () => ({
  readThemePreference: () => 'light',
  writeThemePreference: jest.fn(),
}))

// eslint-disable-next-line import/first -- the mocks above must register before the store loads
import { Appearance } from 'react-native'
import { useThemeStore } from '../theme-store'

const setColorScheme = jest.mocked(Appearance.setColorScheme)

describe('theme store', () => {
  it('pins the native appearance to the app theme, so the status bar matches it', () => {
    useThemeStore.getState().hydrate()
    expect(setColorScheme).toHaveBeenLastCalledWith('light')

    useThemeStore.getState().setPreference('dark')
    expect(setColorScheme).toHaveBeenLastCalledWith('dark')

    // System hands control back to the phone's own setting.
    useThemeStore.getState().setPreference('system')
    expect(setColorScheme).toHaveBeenLastCalledWith('unspecified')
  })
})
