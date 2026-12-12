import { StatusBar } from 'expo-status-bar'
import { useUniwind } from 'uniwind'

export function ShellUiThemeStatusBar() {
  const { theme } = useUniwind()
  return <StatusBar animated style={theme === 'dark' ? 'light' : 'dark'} />
}
