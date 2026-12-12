import { Platform } from 'react-native'
import { requestPinWidget, requestWidgetUpdate, type WidgetTaskHandler } from 'react-native-android-widget'
import { WATCHLIST_WIDGET, watchlistWidget } from './watchlist-widget'
import { cachedWidgetSnapshot, loadWidgetSnapshot, setWidgetAssets } from './widget-data'

/** Runs headless when the launcher adds, resizes or refreshes the widget (about every 30 minutes). */
export const widgetTaskHandler: WidgetTaskHandler = async ({ widgetInfo, widgetAction, renderWidget }) => {
  if (widgetInfo.widgetName !== WATCHLIST_WIDGET) return
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return

  const size = { width: widgetInfo.width, height: widgetInfo.height }
  // Show the last prices straight away, then redraw with fresh ones.
  const cached = cachedWidgetSnapshot()
  if (cached) renderWidget(watchlistWidget({ snapshot: cached, ...size }))
  renderWidget(watchlistWidget({ snapshot: await loadWidgetSnapshot(), ...size }))
}

/** Called by the app when holdings change, so the widget follows what you own. */
export async function refreshWidget(assetIds?: string[]) {
  if (Platform.OS !== 'android') return
  if (assetIds) setWidgetAssets(assetIds)
  const snapshot = await loadWidgetSnapshot()
  await requestWidgetUpdate({
    widgetName: WATCHLIST_WIDGET,
    renderWidget: ({ width, height }) => watchlistWidget({ snapshot, width, height }),
  }).catch(() => undefined)
}

/** Asks the launcher to place the widget. False when the launcher can't pin widgets. */
export function pinWidget() {
  return requestPinWidget({ widgetName: WATCHLIST_WIDGET }).catch(() => false)
}
