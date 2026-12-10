import { ChevronDown } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import {
  inlineText,
  parseAgentMessage,
  parseInlines,
  type AgentBlock,
  type AgentInline,
  type TableAlign,
} from '@/lib/agent-markdown'
import { groupBubbles, isLabel } from './reply-bubbles'
import { holdOpenDetails } from './reply-details'
import { columnWidths, tableShape } from './table-layout'
import { haptic } from '@/services/haptics'

const BODY = 'text-[16px] leading-[22px] text-foreground'
const HEADING = { 1: 'text-[18px] leading-[24px]', 2: 'text-[17px] leading-[23px]', 3: 'text-[16px] leading-[22px]' }
/** Bullets step down in weight as lists nest: a dot, a ring, then a small square. */
const BULLETS = [
  'size-[5px] rounded-full bg-foreground',
  'size-[5px] rounded-full border border-foreground',
  'size-1 bg-muted',
]

/**
 * Agent replies, formatted with the web app's markdown parser: headings, bold, italic, struck
 * and inline code, links, nested and numbered lists, quotes, code blocks, tables and rules.
 * Dollar amounts and percentages use Geist, as on the web. The raw indicator readout in
 * `:::details` fences folds into a Details row. A reply is split into several bubbles.
 */
export function useReplyBubbles(content: string): AgentBlock[][] {
  return useMemo(() => groupBubbles(parseAgentMessage(holdOpenDetails(content))), [content])
}

/** The blocks of one bubble. */
export function BubbleContent({ blocks }: { blocks: AgentBlock[] }) {
  return (
    <View className="gap-2">
      {blocks.map((block, index) => (
        <Block key={index} block={block} first={index === 0} label={index < blocks.length - 1 && isLabel(block)} />
      ))}
    </View>
  )
}

/** `label`: a short line the agent wrote as a heading, set in the body's semibold. */
function Block({ block, first, label }: { block: AgentBlock; first: boolean; label?: boolean }) {
  const colors = useColors()
  switch (block.type) {
    case 'paragraph':
      return <Lines lines={block.lines} strong={label} />
    case 'heading':
      return (
        <Text
          accessibilityRole="header"
          className={cn(
            'font-display font-bold tracking-tight text-foreground',
            HEADING[block.level],
            !first && 'pt-1',
          )}
        >
          <Inlines inlines={block.inlines} />
        </Text>
      )
    case 'list':
      return <List block={block} />
    case 'quote':
      return (
        <View className="border-l-2 border-border-strong pl-3">
          <Lines lines={block.lines} muted />
        </View>
      )
    case 'code':
      return (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="rounded-[14px] border border-border bg-background"
          contentContainerClassName="px-3 py-2.5"
        >
          <Text selectable style={[styles.mono, { color: colors.foreground }]} className="text-[13px] leading-[19px]">
            {block.text}
          </Text>
        </ScrollView>
      )
    case 'table':
      return <Table block={block} />
    case 'rule':
      return <View className="my-1 h-px bg-border" />
    case 'details':
      return <Details lines={block.text.split('\n').filter((line) => /[\p{L}\p{N}]/u.test(line))} />
  }
}

function Lines({ lines, muted, strong }: { lines: AgentInline[][]; muted?: boolean; strong?: boolean }) {
  return (
    <Text className={cn(BODY, muted && 'text-muted', strong && 'font-semibold')}>
      {lines.map((line, index) => (
        <Text key={index}>
          {index > 0 ? '\n' : null}
          <Inlines inlines={line} />
        </Text>
      ))}
    </Text>
  )
}

function List({ block }: { block: Extract<AgentBlock, { type: 'list' }> }) {
  // Numbers count top-level items only, so nested bullets don't shift them.
  let number = block.start - 1
  return (
    <View className="gap-1.5">
      {block.items.map((item, index) => {
        const depth = Math.min(item.depth, 3)
        if (depth === 0) number++
        return (
          <View key={index} className="flex-row gap-2.5 pr-1" style={{ paddingLeft: depth * 18 }}>
            {block.ordered && depth === 0 ? (
              <Text className="min-w-[18px] font-money text-[16px] leading-[22px] text-muted tabular-nums">
                {number}.
              </Text>
            ) : (
              <View className="h-[22px] w-[10px] items-center justify-center">
                <View className={BULLETS[Math.min(depth, BULLETS.length - 1)]} />
              </View>
            )}
            <Text className={cn(BODY, 'shrink')}>
              <Inlines inlines={item.inlines} />
            </Text>
          </View>
        )
      })}
    </View>
  )
}

const ALIGN: Record<NonNullable<TableAlign>, string> = { left: 'text-left', center: 'text-center', right: 'text-right' }

type TableBlock = Extract<AgentBlock, { type: 'table' }>

function Table({ block }: { block: TableBlock }) {
  const layout = useMemo(() => {
    const header = block.header.map(inlineText)
    const rows = block.rows.map((row) => row.map(inlineText))
    return { shape: tableShape(header, rows), widths: columnWidths(header, rows) }
  }, [block])
  return layout.shape === 'grid' ? <GridTable block={block} widths={layout.widths} /> : <StackedTable block={block} />
}

/** Each row as a card: its first cell as the title, then every other column as a label over its value. */
function StackedTable({ block }: { block: TableBlock }) {
  return (
    <View className="gap-2">
      {block.rows.map((row, index) => (
        <View key={index} className="gap-2 rounded-[14px] border border-border bg-background px-3 py-2.5">
          <Text className="text-[15px] font-semibold leading-[20px] text-foreground">
            <Inlines inlines={row[0] ?? []} />
          </Text>
          {block.header.slice(1).map((title, offset) =>
            row[offset + 1]?.length ? (
              <View key={offset} className="gap-0.5">
                <Text className="text-[12px] font-medium text-muted">
                  <Inlines inlines={title} />
                </Text>
                <Text className="text-[14px] leading-[20px] text-foreground">
                  <Inlines inlines={row[offset + 1]} />
                </Text>
              </View>
            ) : null,
          )}
        </View>
      ))}
    </View>
  )
}

function GridTable({ block, widths }: { block: TableBlock; widths: number[] }) {
  const align = (column: number) => ALIGN[block.align[column] ?? 'left']
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="rounded-[14px] border border-border bg-background"
    >
      <View>
        <View className="flex-row bg-panel-subtle">
          {block.header.map((cell, column) => (
            <Text
              key={column}
              style={{ width: widths[column] }}
              className={cn('px-3 py-2 text-[12px] font-medium text-muted', align(column))}
            >
              <Inlines inlines={cell} />
            </Text>
          ))}
        </View>
        {block.rows.map((row, index) => (
          <View key={index} className="flex-row border-t border-border">
            {block.header.map((_, column) => (
              <Text
                key={column}
                style={{ width: widths[column] }}
                className={cn('px-3 py-2 text-[13px] leading-[18px] text-foreground', align(column))}
              >
                <Inlines inlines={row[column] ?? []} />
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

function Details({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false)
  const colors = useColors()
  if (!lines.length) return null
  return (
    <View className="gap-1.5">
      <Pressable
        onPress={() => setOpen((value) => !value)}
        onPressIn={haptic.tap}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-1 self-start py-1 active:opacity-60"
      >
        <Text className="text-[13px] font-medium text-muted">Details</Text>
        <View className={open ? 'rotate-180' : undefined}>
          <ChevronDown size={14} color={colors.muted} />
        </View>
      </Pressable>
      {open ? (
        <View className="gap-1">
          {lines.map((line, i) => (
            <Text key={i} className="font-money text-[12px] leading-[17px] text-muted tabular-nums">
              <Inlines inlines={parseInlines(line.trim())} />
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const FIGURE = /([-+]?\$[\d,]+(?:\.\d+)?[KMB]?|[-+]?\d+(?:\.\d+)?%)/g

/** Nested text keeps the parent's size; colors go in style because nested text ignores color classes. */
function Inlines({ inlines }: { inlines: AgentInline[] }) {
  const colors = useColors()
  return inlines.map((inline, index) => {
    switch (inline.type) {
      case 'strong':
        return (
          <Text key={index} className="font-semibold">
            <Figures text={inline.text} />
          </Text>
        )
      case 'em':
        return (
          <Text key={index} className="italic">
            {inline.text}
          </Text>
        )
      case 'strike':
        return (
          <Text key={index} className="line-through" style={{ color: colors.muted }}>
            {inline.text}
          </Text>
        )
      case 'code':
        return (
          <Text key={index} style={[styles.mono, styles.inlineCode, { backgroundColor: colors.background }]}>
            {` ${inline.text} `}
          </Text>
        )
      case 'link':
        return (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(inline.href)}
            onPressIn={haptic.tap}
            className="underline"
            style={{ color: colors.link }}
          >
            {inline.label}
          </Text>
        )
      case 'text':
        return <Figures key={index} text={inline.text} />
    }
  })
}

function Figures({ text }: { text: string }) {
  return text.split(FIGURE).map((piece, index) =>
    index % 2 === 1 ? (
      <Text key={index} className="font-money font-medium tabular-nums">
        {piece}
      </Text>
    ) : (
      piece
    ),
  )
}

const styles = StyleSheet.create({
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  inlineCode: { fontSize: 13 },
})
