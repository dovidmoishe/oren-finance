import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio'
import { File } from 'expo-file-system'
import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { Alert, AppState } from 'react-native'
import { ApiError } from '@/services/api-client'
import { transcribeVoice } from '@/services/voice-service'

type Phase = 'idle' | 'starting' | 'recording' | 'transcribing'
const options = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }

export function useVoice(onDraft: (text: string) => void) {
  const recorder = useAudioRecorder(options)
  const [phase, setPhase] = useState<Phase>('idle')
  const active = useRef<AbortController | null>(null)
  const finish = useRef<(() => void) | null>(null)
  const cancel = useCallback(() => {
    active.current?.abort()
    finish.current?.()
  }, [])

  useFocusEffect(
    useCallback(() => {
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'background') cancel()
      })
      return () => {
        listener.remove()
        cancel()
      }
    }, [cancel]),
  )

  async function start() {
    if (active.current) return
    const job = new AbortController()
    active.current = job
    setPhase('starting')
    let uri: string | null = null
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const permission = await requestRecordingPermissionsAsync()
      if (job.signal.aborted) return
      if (!permission.granted) {
        Alert.alert('Microphone access needed', 'Allow microphone access for Oren in Settings to dictate a message.')
        return
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      try {
        if (job.signal.aborted) return
        await recorder.prepareToRecordAsync()
        uri = recorder.uri
        try {
          if (job.signal.aborted) return
          recorder.record()
          setPhase('recording')
          await new Promise<void>((resolve) => {
            finish.current = resolve
            timeout = setTimeout(resolve, 60000)
          })
        } finally {
          clearTimeout(timeout)
          finish.current = null
          setPhase('transcribing')
          await recorder.stop()
          uri = recorder.uri
        }
      } finally {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: false })
      }
      if (job.signal.aborted) return
      if (!uri) throw new Error('No recording file')
      timeout = setTimeout(() => {
        if (job.signal.aborted) return
        job.abort()
        Alert.alert('Transcription timed out', 'Check your connection and try again.')
      }, 35000)
      const text = await transcribeVoice(uri, job.signal)
      if (!job.signal.aborted) onDraft(text)
    } catch (error) {
      if (!job.signal.aborted) showVoiceError(error)
    } finally {
      clearTimeout(timeout)
      active.current = null
      setPhase('idle')
      if (uri) {
        try {
          const file = new File(uri)
          if (file.exists) file.delete()
        } catch {
          // Expo stores recordings in the disposable cache if immediate deletion fails.
        }
      }
    }
  }

  return { phase, recorder, start, cancel, stop: () => finish.current?.() }
}

function showVoiceError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return Alert.alert('Sign in to use voice input.')
    if (error.status === 429) return Alert.alert('Voice limit reached', 'Try again later or type your message.')
  }
  Alert.alert('Voice input failed', 'Try recording again or type your message.')
}
