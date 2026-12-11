import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal, ScrollView, View, useWindowDimensions } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Asset } from 'expo-asset'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Pause, Play, RotateCcw, Share2 } from 'lucide-react-native'
import { WebView } from 'react-native-webview'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { historyReplay } from '@/lib/history-replay'
import { DEMO_MODE } from '@/services/config'
import type { StrategyTestResult } from '@/types/strategies'
import { filmHtml } from './film'

type Props = { result: StrategyTestResult }

export function HistoryReplay({ result }: Props) {
  const [open, setOpen] = useState(false)
  const colors = useColors()
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={<Play size={16} color={colors.foreground} />}
        onPress={() => setOpen(true)}
      >
        Watch replay
      </Button>
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        {open && <Player result={result} close={() => setOpen(false)} />}
      </Modal>
    </>
  )
}

async function loadPainting() {
  const asset = await Asset.fromModule(require('@/assets/images/valley.webp')).downloadAsync()
  return asset.localUri ? new File(asset.localUri).base64() : ''
}

function useReplay(result: StrategyTestResult) {
  const [painting, setPainting] = useState<string>()
  const [status, setStatus] = useState<'loading' | 'playing' | 'paused' | 'ended'>('loading')
  const [clip, setClip] = useState<File>()
  const [error, setError] = useState('')
  const [sharing, setSharing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const source = useMemo(
    () => (painting === undefined ? null : { html: filmHtml(historyReplay(result, DEMO_MODE), painting) }),
    [result, painting],
  )

  useEffect(() => {
    // The replay also works on a white canvas when the painting is unavailable.
    let active = true
    void loadPainting()
      .catch(() => '')
      .then((image) => {
        if (active) setPainting(image)
      })
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(
    () => () => {
      if (clip?.exists) clip.delete()
    },
    [clip],
  )

  useEffect(() => {
    if (status === 'paused' || clip || error) return
    const timer = setTimeout(() => setError('The replay took too long to prepare.'), 35000)
    return () => clearTimeout(timer)
  }, [status, clip, error, attempt])

  function receive(message: string) {
    if (message === 'playing' || message === 'paused' || message === 'ended') {
      setStatus(message)
      return
    }
    if (message === 'unsupported') {
      setError('Video recording is unavailable on this device.')
      return
    }
    const match = /^data:video\/(mp4|webm);base64,/.exec(message)
    if (!match) return
    const file = new File(Paths.cache, 'oren-replay-' + Date.now() + '.' + match[1])
    try {
      file.create()
      file.writeSync(message.slice(match[0].length), { encoding: 'base64' })
      setClip(file)
      setError('')
    } catch {
      if (file.exists) file.delete()
      setError('Could not save the replay. Check your available storage.')
    }
  }

  async function share() {
    if (!clip || sharing) return
    setSharing(true)
    setError('')
    try {
      const mp4 = clip.extension === '.mp4'
      await Sharing.shareAsync(clip.uri, {
        dialogTitle: 'Share replay',
        mimeType: mp4 ? 'video/mp4' : 'video/webm',
        UTI: mp4 ? 'public.mpeg-4' : 'org.webmproject.webm',
      })
    } catch {
      setError('Could not open sharing. Try again.')
    } finally {
      setSharing(false)
    }
  }

  function retry() {
    setClip(undefined)
    setPainting(undefined)
    setStatus('loading')
    setError('')
    setAttempt((value) => value + 1)
  }
  return { source, status, clip, error, sharing, attempt, receive, share, retry, setError }
}

function Player({ result, close }: Props & { close: () => void }) {
  const player = useRef<WebView<unknown>>(null)
  const colors = useColors()
  const { width, height } = useWindowDimensions()
  const size = Math.max(220, Math.min(width - 40, (height - 240) * 0.8))
  const { source, status, clip, error, sharing, attempt, receive, share, retry, setError } = useReplay(result)
  const Control = status === 'playing' ? Pause : status === 'ended' ? RotateCcw : Play
  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <ScrollView contentContainerClassName="gap-4 px-5 py-4">
        <View className="flex-row items-center justify-between">
          <Text className="font-display text-[22px] font-bold text-foreground">History replay</Text>
          <Button size="sm" variant="ghost" onPress={close} disabled={sharing}>
            Done
          </Button>
        </View>
        <View
          className="self-center overflow-hidden rounded-3xl bg-panel-subtle"
          style={{ width: size, height: size * 1.25 }}
        >
          {source && (
            <WebView<unknown>
              key={attempt}
              ref={player}
              source={source}
              scrollEnabled={false}
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
              onMessage={(event) => receive(event.nativeEvent.data)}
              onError={() => setError('Could not load the replay.')}
              onContentProcessDidTerminate={() => setError('Replay interrupted.')}
              onRenderProcessGone={() => setError('Replay interrupted.')}
            />
          )}
        </View>
        <View className="flex-row gap-3">
          <Button
            variant="secondary"
            className="flex-1"
            loading={status === 'loading'}
            icon={<Control size={17} color={colors.foreground} />}
            onPress={() => player.current?.injectJavaScript('window.toggle();true;')}
          >
            {status === 'playing' ? 'Pause' : status === 'ended' ? 'Replay' : 'Play'}
          </Button>
          <Button
            className="flex-1"
            disabled={!clip}
            loading={sharing}
            icon={<Share2 size={17} color={colors.background} />}
            onPress={share}
          >
            Share video
          </Button>
        </View>
        {error ? (
          <View className="gap-2">
            <Text className="text-center text-sm text-negative">{error}</Text>
            <Button size="sm" variant="ghost" onPress={retry}>
              Restart replay
            </Button>
          </View>
        ) : !clip ? (
          <Text className="text-center text-sm text-muted">Finish watching to share the video.</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}
