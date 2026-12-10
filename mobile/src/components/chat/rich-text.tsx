import { ChevronDown } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { splitReplyDetails } from './reply-details'

/**
 * Minimal markdown for agent replies: paragraphs, bullet lines and **bold**. Figures use Geist, as on the web.
 * The indicator readout in `:::details` fences folds into a Details row, as on the web.
 */
export function RichText({ content }: { content: string }) {
  const { text, details } = splitReplyDetails(content)
  const blocks = text ? text.split(/\n{2,}/) : []
  return (
    <View className="gap-2">
      {blocks.map((block, b) => {
        const lines = block.split('\n')
        const isList = lines.every((l) => /^\s*[-*•] /.test(l))
        if (isList) {
          return (
            <View key={b} className="gap-1.5">
              {lines.map((line, i) => (
                <View key={i} className="flex-row gap-2.5 pr-2">
                  <View className="mt-[8px] size-1 rounded-full bg-muted" />
                  <View className="flex-1">
                    <Inline text={line.replace(/^\s*[-*•] /, '')} />
                  </View>
                </View>
              ))}
            </View>
          )
        }
        return <Inline key={b} text={block} />
      })}
      {details.length > 0 ? <Details lines={details} /> : null}
    </View>
  )
}

function Details({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false)
  const colors = useColors()
  return (
    <View className="gap-1.5">
      <Pressable
        onPress={() => setOpen((value) => !value)}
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
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const FIGURE = /([-+]?\$[\d,]+(?:\.\d+)?[KMB]?|[-+]?\d+(?:\.\d+)?%)/g

function Inline({ text }: { text: string }) {
  return (
    <Text className="text-[15px] leading-[21px] text-foreground">
      {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
        const bold = part.startsWith('**') && part.endsWith('**')
        const body = bold ? part.slice(2, -2) : part
        return (
          <Text key={i} className={bold ? 'font-semibold' : undefined}>
            {body.split(FIGURE).map((piece, j) =>
              j % 2 === 1 ? (
                <Text key={j} className="font-money font-medium tabular-nums">
                  {piece}
                </Text>
              ) : (
                piece
              ),
            )}
          </Text>
        )
      })}
    </Text>
  )
}
