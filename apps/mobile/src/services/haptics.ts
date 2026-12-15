import * as Haptics from 'expo-haptics'
import { readJson, writeJson } from './storage'

const KEY = 'oren-haptics-v1'

let enabled = readJson<boolean>(KEY) ?? true

export function hapticsEnabled() {
  return enabled
}

export function setHapticsEnabled(next: boolean) {
  enabled = next
  writeJson(KEY, next)
}

function fire(play: () => Promise<void>) {
  if (!enabled) return
  // Feedback is a nicety: a device without a haptic engine rejects, and that is fine.
  play().catch(() => undefined)
}

/**
 * The app's one vocabulary for touch feedback, so the same kind of moment always feels the same.
 *
 * - `tap`: a button, row or card was pressed (fire on press-in so it lands with the finger).
 * - `select`: a choice changed — a tab, a toggle, the bar under a scrubbing finger.
 * - `grab`: something picked up under a long press — the chart crosshair, a message to copy.
 * - `edge`: a drag ran into a limit, like the chart's closest zoom or its first bar.
 * - `success`, `warning`, `error`: how an action ended.
 */
export const haptic = {
  tap: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  select: () => fire(() => Haptics.selectionAsync()),
  grab: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  edge: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid)),
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
}
