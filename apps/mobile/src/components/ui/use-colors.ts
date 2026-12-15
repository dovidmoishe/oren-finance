import { useCSSVariable } from 'uniwind'

/** Theme colors for props that cannot take a className, such as icon colors and SVG strokes. */
export function useColors() {
  const [
    foreground,
    muted,
    background,
    border,
    positive,
    negative,
    brand,
    ink,
    inkForeground,
    panel,
    link,
    borderStrong,
    danger,
    warning,
  ] = useCSSVariable([
    '--color-foreground',
    '--color-muted',
    '--color-background',
    '--color-border',
    '--color-positive',
    '--color-negative',
    '--color-brand',
    '--color-ink',
    '--color-ink-foreground',
    '--color-panel',
    '--color-link',
    '--color-border-strong',
    '--color-danger',
    '--color-warning',
  ]) as string[]
  return {
    foreground,
    muted,
    background,
    border,
    positive,
    negative,
    brand,
    ink,
    inkForeground,
    panel,
    link,
    borderStrong,
    danger,
    warning,
  }
}
