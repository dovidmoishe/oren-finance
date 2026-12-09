import { View } from 'react-native'
import { Text } from '@/components/ui/text'

/** Minimal markdown for agent replies: paragraphs, bullet lines and **bold**. Figures use Geist, as on the web. */
export function RichText({ content }: { content: string }) {
  const blocks = content.split(/\n{2,}/)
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
