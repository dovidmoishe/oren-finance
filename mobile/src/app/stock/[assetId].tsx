import { useState } from 'react'
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, View } from 'react-native'
import { haptic } from '@/services/haptics'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, Bell, BellRing, ChartCandlestick, ChartLine, Share2, Sparkles } from 'lucide-react-native'
import { Glass, GlassTarget, useGlassTarget } from 'oren-glass'
import { cn } from 'heroui-native/utils'
import { CoinGeckoAttribution } from '@/components/cards/coingecko-attribution'
import { PriceChart } from '@/components/stock/price-chart'
import type { ChartMode } from '@/components/stock/price-chart-geometry'
import { Button } from '@/components/ui/button'
import { ChangePill } from '@/components/ui/change-pill'
import { useGlassTint } from '@/components/ui/glass-theme'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { formatCompactUsd, formatPct, formatUsd } from '@/lib/format'
import { useAgentStore } from '@/store/agent-store'
import { alertTarget } from '@/services/alerts-service'
import { useCreatePriceAlert, usePriceAlerts } from '@/store/alerts-queries'
import { useStock, useStockChart, useStockCoinGecko } from '@/store/stock-queries'
import type { ChartRange, MarketCandle, TokenizedEquityVariant } from '@/types'

const RANGES: ChartRange[] = ['1D', '1W', '1M', '3M', '1Y']
const RANGE_LABEL: Record<ChartRange, string> = {
  '1D': 'today',
  '1W': 'past week',
  '1M': 'past month',
  '3M': 'past 3 months',
  '1Y': 'past year',
  ALL: 'all time',
}

export default function StockScreen() {
  const { assetId } = useLocalSearchParams<{ assetId: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const [range, setRange] = useState<ChartRange>('1D')
  const [scrubIndex, setScrubIndex] = useState<number | null>(null)
  const [mode, setMode] = useState<ChartMode>('line')
  /** True while a finger works the chart, so the page holds its scroll. */
  const [chartBusy, setChartBusy] = useState(false)
  const detail = useStock(assetId)
  const chart = useStockChart(assetId, range)
  const { data: coingecko } = useStockCoinGecko(assetId)
  const newChat = useAgentStore((s) => s.newChat)
  const send = useAgentStore((s) => s.send)
  const alerts = usePriceAlerts(assetId)
  const createAlert = useCreatePriceAlert()
  const glass = useGlassTint()
  const { attach: attachGlassTarget, targetId: glassTargetId } = useGlassTarget()
  const [footerHeight, setFooterHeight] = useState(0)
  const headerSpace = insets.top + 60

  const stock = detail.data
  const variant = stock?.variants[0]
  const issuer = variant ? issuerOf(variant) : undefined
  const candles = chart.data ?? []
  const closes = candles.map((c) => c.close)
  // Alerts watch one token of the stock; the API lists which ones can carry an alert.
  const alertMint =
    stock?.variants.find((v) => alerts.data?.variants.includes(v.mint))?.mint ?? alerts.data?.variants[0]
  const canAlert = Boolean(alerts.data?.enabled && alertMint)
  const hasAlert = alerts.data?.alerts.some((a) => a.state === 'active') ?? false

  // Headline follows the finger while scrubbing; otherwise it shows the live price and range change.
  const first = closes[0]
  const shown = scrubIndex !== null ? closes[scrubIndex] : (stock?.priceUsd ?? closes[closes.length - 1])
  const rangeChange =
    range === '1D' || !first ? stock?.change24hPct : ((closes[closes.length - 1] - first) / first) * 100
  const shownChange = scrubIndex !== null && first ? ((closes[scrubIndex] - first) / first) * 100 : rangeChange
  const caption = scrubIndex !== null ? formatTime(candles[scrubIndex]?.timestamp, range) : RANGE_LABEL[range]
  const scrubbed = scrubIndex !== null ? candles[scrubIndex] : undefined

  // Pushed over this screen, so Back returns to the stock rather than the drawer's last page.
  const askOren = (prompt: string) => {
    newChat()
    router.push('/ask')
    void send(prompt, { page: 'stock', assetId })
  }

  const setAlert = () => {
    if (hasAlert) return router.navigate('/alerts')
    if (!stock?.priceUsd || !alertMint || createAlert.isPending) return
    const target = alertTarget(stock.priceUsd * 0.95)
    createAlert.mutate(
      { assetId, ticker: stock.ticker, mint: alertMint, direction: 'below', target },
      {
        onSuccess: () => {
          haptic.success()
          Alert.alert('Alert set', `We'll email you if ${stock.ticker} falls below ${formatUsd(Number(target))}.`)
        },
        onError: (error) => Alert.alert('Could not set the alert', error.message),
      },
    )
  }

  if (!stock) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        {detail.error ? (
          <Text className="text-base text-negative">{detail.error.message}</Text>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    )
  }

  return (
    <View className="flex-1 bg-background">
      {/* Page content scrolls behind the glass header buttons and the Buy/Sell bar. */}
      <GlassTarget ref={attachGlassTarget} className="flex-1">
        <View className="flex-1 bg-background">
          <ScrollView
            contentContainerStyle={{ paddingTop: headerSpace, paddingBottom: footerHeight + 24 }}
            scrollEnabled={scrubIndex === null && !chartBusy}
          >
            <View className="gap-3 px-5 pt-1">
              <View className="flex-row items-center gap-2">
                <StockLogo ticker={stock.ticker} uri={stock.logoUrl} size={36} />
                {variant ? (
                  <View className="rounded-full bg-panel-subtle px-3 py-1.5">
                    <Text className="text-[13px] font-medium text-foreground">
                      {variant.symbol}
                      {issuer ? <Text className="text-[13px] text-muted"> · {issuer}</Text> : null}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View>
                <Text className="text-[17px] font-medium text-muted">{stock.name}</Text>
                <View className="mt-0.5 flex-row items-center justify-between">
                  <Text className="font-money text-[40px] font-semibold tabular-nums tracking-tighter text-foreground">
                    {formatUsd(shown)}
                  </Text>
                  <ChangePill value={shownChange} />
                </View>
                {/* Candles swap the caption for the bar's prices, so the page doesn't shift. */}
                {mode === 'candles' && scrubbed ? (
                  <Ohlc candle={scrubbed} />
                ) : (
                  <Text className="text-[14px] text-muted">{caption}</Text>
                )}
              </View>
            </View>

            <View className="mt-4">
              {closes.length > 1 ? (
                <PriceChart
                  key={range}
                  candles={candles}
                  mode={mode}
                  range={range}
                  height={300}
                  onScrub={setScrubIndex}
                  onInteract={setChartBusy}
                />
              ) : (
                <View className="h-[300px] items-center justify-center">
                  <ActivityIndicator color={colors.muted} />
                </View>
              )}
            </View>

            <View className="mx-5 mt-3 flex-row gap-2">
              <View className="flex-1 flex-row rounded-full bg-panel-subtle p-1">
                {RANGES.map((r) => (
                  <Pressable
                    key={r}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: r === range }}
                    onPress={() => {
                      if (r !== range) haptic.select()
                      setRange(r)
                    }}
                    className={cn('flex-1 items-center rounded-full py-2', r === range && 'bg-background')}
                  >
                    <Text className={cn('text-[13px] font-semibold', r === range ? 'text-foreground' : 'text-muted')}>
                      {r}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View className="flex-row rounded-full bg-panel-subtle p-1">
                {(['line', 'candles'] as const).map((m) => {
                  const Icon = m === 'line' ? ChartLine : ChartCandlestick
                  return (
                    <Pressable
                      key={m}
                      accessibilityRole="tab"
                      accessibilityLabel={m === 'line' ? 'Line chart' : 'Candlestick chart'}
                      accessibilityState={{ selected: m === mode }}
                      onPress={() => {
                        if (m !== mode) haptic.select()
                        setMode(m)
                      }}
                      className={cn('h-9 w-10 items-center justify-center rounded-full', m === mode && 'bg-background')}
                    >
                      <Icon size={17} color={m === mode ? colors.foreground : colors.muted} />
                    </Pressable>
                  )
                })}
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => askOren(`Tell me about ${stock.ticker} right now. What is moving it?`)}
              onPressIn={haptic.tap}
              className="mx-5 mt-6 flex-row items-center gap-3 rounded-[20px] bg-brand-soft px-4 py-3.5 active:opacity-70"
            >
              <Sparkles size={18} color={colors.brand} />
              <View className="flex-1">
                <Text className="text-[15px] font-semibold text-brand-text">Ask Oren about {stock.ticker}</Text>
                <Text className="text-[13px] text-brand-text/80">What is moving it and what to watch</Text>
              </View>
            </Pressable>

            <View className="mx-5 mt-7">
              <Text className="mb-1 text-[17px] font-semibold text-foreground">Token vs stock</Text>
              {/* Name the token CoinGecko priced when it matched one; otherwise the catalog's first token. */}
              <Row label="Token" value={(coingecko?.mint ? coingecko.symbol : variant?.symbol) ?? '—'} />
              <Row label="Issuer" value={(coingecko?.mint ? coingecko.issuer : issuer) ?? '—'} />
              <Row label="Token price" value={formatUsd(coingecko?.priceUsd)} money />
              <Row label="Gap to stock" value={formatGap(coingecko?.gapPct)} money />
              <Row label="Token volume, 24h" value={formatCompactUsd(coingecko?.volume24hUsd)} money />
              <Row label="Pool liquidity" value={formatCompactUsd(stock.liquidityUsd ?? variant?.liquidity)} money />
              <View className="flex-row flex-wrap items-center pt-3">
                <CoinGeckoAttribution source={stock.marketData?.source} />
                {coingecko ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="Open this token on CoinGecko"
                    onPress={() => void Linking.openURL(coingecko.url)}
                    onPressIn={haptic.tap}
                    hitSlop={8}
                  >
                    <Text className="text-xs text-muted">
                      {' · Token from '}
                      <Text className="text-xs font-semibold text-foreground">CoinGecko</Text>
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </ScrollView>
        </View>
      </GlassTarget>

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 top-0 flex-row justify-between px-3"
        style={{ paddingTop: insets.top + 6 }}
      >
        <Glass
          target={glassTargetId}
          radius={22}
          tint={glass.tint}
          edge={glass.edge}
          elevation={glass.elevation}
          rim={glass.rim}
          className="size-11"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            onPressIn={haptic.tap}
            className="size-11 items-center justify-center active:opacity-60"
          >
            <ArrowLeft size={20} color={glass.icon} />
          </Pressable>
        </Glass>
        <View className="flex-row gap-2">
          <Glass
            target={glassTargetId}
            radius={22}
            tint={glass.tint}
            edge={glass.edge}
            elevation={glass.elevation}
            rim={glass.rim}
            className="size-11"
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Share ${stock.ticker}`}
              onPress={() => router.push({ pathname: '/share/[assetId]', params: { assetId } })}
              onPressIn={haptic.tap}
              className="size-11 items-center justify-center active:opacity-60"
            >
              <Share2 size={19} color={glass.icon} />
            </Pressable>
          </Glass>
          {canAlert ? (
            <Glass
              target={glassTargetId}
              radius={22}
              tint={glass.tint}
              edge={glass.edge}
              elevation={glass.elevation}
              rim={glass.rim}
              className="size-11"
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={hasAlert ? 'See your alerts' : 'Email me if it falls 5%'}
                onPress={setAlert}
                onPressIn={haptic.tap}
                className="size-11 items-center justify-center active:opacity-60"
              >
                {hasAlert ? <BellRing size={20} color={glass.icon} /> : <Bell size={20} color={glass.icon} />}
              </Pressable>
            </Glass>
          ) : null}
        </View>
      </View>

      <View
        className="absolute inset-x-0 bottom-0 px-3"
        style={{ paddingBottom: insets.bottom + 8 }}
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
      >
        <Glass
          target={glassTargetId}
          radius={34}
          blur={4}
          refraction={18}
          tint={glass.tint}
          edge={glass.edge}
          elevation={glass.elevation}
          rim={glass.rim}
          className="flex-row gap-2 p-2"
        >
          {/* Pills sit concentric with the round glass bar. */}
          <Button
            variant="secondary"
            shape="pill"
            className="flex-1"
            onPress={() => askOren(`Sell my ${stock.ticker}`)}
          >
            Sell
          </Button>
          <Button shape="pill" className="flex-1" onPress={() => askOren(`Buy $25 of ${stock.ticker}`)}>
            Buy
          </Button>
        </Glass>
      </View>
    </View>
  )
}

function Row({ label, value, money }: { label: string; value: string; money?: boolean }) {
  return (
    <View className="flex-row items-center justify-between border-b border-border py-3.5">
      <Text className="text-[15px] text-muted">{label}</Text>
      <Text className={cn('text-[15px] font-medium text-foreground', money && 'font-money tabular-nums')}>{value}</Text>
    </View>
  )
}

/** How far the token trades from the stock: "0.4% above", "1.2% below" or "—" when unknown. */
function formatGap(gapPct?: number) {
  if (gapPct === undefined) return '—'
  if (Math.abs(gapPct) < 0.005) return 'Even'
  return `${formatPct(Math.abs(gapPct), false)} ${gapPct > 0 ? 'above' : 'below'}`
}

/** Some feeds repeat the symbol as the issuer; the token name ("Nvidia - Backpack Securities") then carries it. */
function issuerOf(variant: TokenizedEquityVariant) {
  if (variant.issuer && variant.issuer !== variant.symbol) return variant.issuer
  return variant.name.split(' - ')[1]?.trim() || undefined
}

/** The scrubbed candle's open, high, low and close, under the headline. */
function Ohlc({ candle }: { candle: MarketCandle }) {
  const fields = [
    ['O', candle.open],
    ['H', candle.high],
    ['L', candle.low],
    ['C', candle.close],
  ] as const
  return (
    <View className="h-5 flex-row items-center gap-3">
      {fields.map(([label, value]) => (
        <Text key={label} className="text-[12px] text-muted">
          {label} <Text className="font-money text-[12px] tabular-nums text-foreground">{formatUsd(value)}</Text>
        </Text>
      ))}
    </View>
  )
}

function formatTime(iso: string | undefined, range: ChartRange) {
  if (!iso) return ''
  const date = new Date(iso)
  return range === '1D' || range === '1W'
    ? date.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
