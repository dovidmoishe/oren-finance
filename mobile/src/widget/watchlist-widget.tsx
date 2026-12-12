'use no memo'
// Widget trees are built outside React's renderer, so the compiler's memo hooks must stay out.

import { FlexWidget, ImageWidget, SvgWidget, TextWidget, type HexColor } from 'react-native-android-widget'
import { formatPct, formatUsd } from '@/lib/format'
import type { WidgetRow, WidgetSnapshot } from './widget-data'

export const WATCHLIST_WIDGET = 'Watchlist'

const mark = require('@/assets/images/oren-mark.png')

type Palette = {
  background: HexColor
  foreground: HexColor
  muted: HexColor
  border: HexColor
  positive: HexColor
  negative: HexColor
}

// Mirrors the panel, ink and price tokens in global.css.
const LIGHT: Palette = {
  background: '#ffffff',
  foreground: '#111111',
  muted: '#6b6b66',
  border: '#ededea',
  positive: '#138a4b',
  negative: '#d3343b',
}
const DARK: Palette = {
  background: '#141414',
  foreground: '#ededed',
  muted: '#a3a3a3',
  border: '#262626',
  positive: '#3ecf7e',
  negative: '#f87171',
}

const HEADER = 34
const MIN_ROW = 46

type Props = { snapshot?: WidgetSnapshot; width: number; height: number }

/** Light and dark versions; the launcher picks one with the system theme. */
export function watchlistWidget(props: Props) {
  return { light: <WatchlistWidget {...props} palette={LIGHT} />, dark: <WatchlistWidget {...props} palette={DARK} /> }
}

function WatchlistWidget({ snapshot, width, height, palette }: Props & { palette: Palette }) {
  const fits = Math.max(1, Math.floor((height - HEADER - 24) / MIN_ROW))
  const rows = snapshot?.rows.slice(0, fits) ?? []
  const roomy = width >= 250

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'oren://' }}
      accessibilityLabel="Open Oren"
      style={{
        width: 'match_parent',
        height: 'match_parent',
        flexDirection: 'column',
        backgroundColor: palette.background,
        borderRadius: 24,
        paddingHorizontal: 16,
        paddingVertical: 12,
      }}
    >
      <FlexWidget style={{ width: 'match_parent', height: HEADER, flexDirection: 'row', alignItems: 'center' }}>
        <ImageWidget image={mark} imageWidth={20} imageHeight={20} radius={10} />
        <TextWidget
          text="Oren"
          style={{ marginLeft: 7, fontSize: 13, fontFamily: 'FamiljenGrotesk-SemiBold', color: palette.foreground }}
        />
        <FlexWidget style={{ flex: 1 }} />
        <TextWidget
          text={stamp(snapshot)}
          style={{ fontSize: 11, fontFamily: 'FamiljenGrotesk-Medium', color: palette.muted }}
        />
      </FlexWidget>

      {rows.length ? (
        rows.map((row) => <Row key={row.assetId} row={row} roomy={roomy} palette={palette} />)
      ) : (
        <FlexWidget style={{ flex: 1, width: 'match_parent', justifyContent: 'center' }}>
          <TextWidget
            text="Open Oren to load prices"
            style={{ fontSize: 13, fontFamily: 'FamiljenGrotesk-Medium', color: palette.muted }}
          />
        </FlexWidget>
      )}
    </FlexWidget>
  )
}

function Row({ row, roomy, palette }: { row: WidgetRow; roomy: boolean; palette: Palette }) {
  const up = (row.change24hPct ?? 0) >= 0
  const tone = up ? palette.positive : palette.negative
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: `oren://stock/${row.assetId}` }}
      accessibilityLabel={`Open ${row.name}`}
      style={{
        width: 'match_parent',
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: 1,
        borderTopColor: palette.border,
      }}
    >
      <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
        <TextWidget
          text={row.ticker}
          style={{ fontSize: 14, fontFamily: 'FamiljenGrotesk-SemiBold', color: palette.foreground }}
        />
        {roomy ? (
          <TextWidget
            text={row.name}
            maxLines={1}
            truncate="END"
            style={{ fontSize: 11, fontFamily: 'FamiljenGrotesk-Regular', color: palette.muted }}
          />
        ) : null}
      </FlexWidget>
      {roomy && row.closes.length > 1 ? (
        <SvgWidget svg={sparkline(row.closes, tone)} style={{ width: 56, height: 22, marginHorizontal: 12 }} />
      ) : null}
      <FlexWidget style={{ width: 80, flexDirection: 'column', alignItems: 'flex-end' }}>
        <TextWidget
          text={formatUsd(row.priceUsd)}
          style={{ fontSize: 14, fontFamily: 'Geist-SemiBold', color: palette.foreground }}
        />
        <TextWidget
          text={formatPct(row.change24hPct)}
          style={{ fontSize: 11, fontFamily: 'Geist-Medium', color: tone }}
        />
      </FlexWidget>
    </FlexWidget>
  )
}

function stamp(snapshot?: WidgetSnapshot) {
  if (!snapshot) return ''
  const time = new Date(snapshot.updatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return snapshot.demo ? `Demo · ${time}` : time
}

function sparkline(values: number[], color: string) {
  const w = 112
  const h = 44
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const points = values
    .map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(3 + (1 - (v - min) / span) * (h - 6)).toFixed(1)}`)
    .join(' ')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
