import { sessionAuthorization } from './session-token'
import { ApiError, apiRequest } from './api-client'

export async function transcribeVoice(uri: string, signal: AbortSignal) {
  const headers = await sessionAuthorization()
  if (!headers.Authorization) throw new ApiError('Sign in to use voice input.', 401)
  const body = new FormData()
  // React Native FormData accepts a local file descriptor where DOM typings require a Blob.
  const recording = { uri, name: 'voice.m4a', type: 'audio/mp4' }
  body.append('audio', recording as unknown as Blob)
  const result = await apiRequest<unknown>('/agent/transcribe', {
    method: 'POST',
    headers,
    body,
    signal,
  })
  if (
    !result ||
    typeof result !== 'object' ||
    !('text' in result) ||
    typeof result.text !== 'string' ||
    !result.text.trim()
  ) {
    throw new Error('Invalid transcript')
  }
  return result.text.trim()
}
