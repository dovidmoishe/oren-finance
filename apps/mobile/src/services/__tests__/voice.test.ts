import { afterEach, beforeEach, expect, it, jest } from '@jest/globals'
import { act, createElement, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'test-renderer'
import { useVoice } from '@/components/chat/use-voice'
import { transcribeVoice } from '../voice-service'

const mockStop = jest.fn()
const mockDelete = jest.fn()
jest.mock('../session-token', () => ({ sessionAuthorization: jest.fn() }))
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: async () => ({ granted: true }),
  setAudioModeAsync: async () => {},
  useAudioRecorder: () => ({
    uri: 'file:///clip.m4a',
    prepareToRecordAsync: async () => {},
    record: jest.fn(),
    stop: mockStop,
  }),
}))
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }))
jest.mock('expo-file-system', () => ({
  File: class {
    exists = true
    delete = mockDelete
  },
}))
jest.mock('../voice-service', () => ({ transcribeVoice: jest.fn() }))

const draft = jest.fn()
const handle = createRef<ReturnType<typeof useVoice>>()
function voice() {
  if (!handle.current) throw new Error('Voice input is unmounted')
  return handle.current
}
function Probe() {
  const state = useVoice(draft)
  useImperativeHandle(handle, () => state, [state])
  return null
}

let root: ReturnType<typeof createRoot>
beforeEach(async () => {
  jest.clearAllMocks()
  root = createRoot()
  await act(async () => {
    root.render(createElement(Probe))
  })
  await act(async () => {
    void voice().start()
  })
})
afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
})

it('delivers a draft only once even if stop is tapped twice', async () => {
  jest.mocked(transcribeVoice).mockResolvedValueOnce('Buy 2 shares')
  await act(async () => {
    voice().stop()
    voice().stop()
  })
  expect(draft).toHaveBeenCalledTimes(1)
  expect(draft).toHaveBeenCalledWith('Buy 2 shares')
  expect(mockDelete).toHaveBeenCalledTimes(1)
})
it('discards a cancelled clip without uploading', async () => {
  await act(async () => {
    voice().cancel()
  })
  expect(mockStop).toHaveBeenCalledTimes(1)
  expect(transcribeVoice).not.toHaveBeenCalled()
  expect(mockDelete).toHaveBeenCalledTimes(1)
})
it('ignores a late transcript after cancellation', async () => {
  let resolve!: (value: string) => void
  const pending = new Promise<string>((done) => {
    resolve = done
  })
  jest.mocked(transcribeVoice).mockReturnValueOnce(pending)
  await act(async () => {
    voice().stop()
  })
  expect(voice().phase).toBe('transcribing')
  await act(async () => {
    voice().cancel()
    resolve('stale')
  })
  expect(draft).not.toHaveBeenCalled()
  expect(voice().phase).toBe('idle')
})
