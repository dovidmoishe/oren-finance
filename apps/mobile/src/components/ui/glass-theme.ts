import { useUniwind } from 'uniwind'

/**
 * Liquid glass settings per theme: a light tint so the backdrop stays visible, a hairline
 * edge and a soft shadow so panes read on a white page, and a brighter rim in dark mode.
 */
export function useGlassTint() {
  const { theme } = useUniwind()
  return theme === 'dark'
    ? { tint: 'rgba(30,30,30,0.32)', rim: 0.28, edge: 'rgba(255,255,255,0.10)', elevation: 0, icon: '#ededed' }
    : { tint: 'rgba(255,255,255,0.18)', rim: 0.55, edge: 'rgba(0,0,0,0.07)', elevation: 6, icon: '#111111' }
}
