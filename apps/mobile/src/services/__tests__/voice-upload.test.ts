import { afterEach, expect, it, jest } from '@jest/globals'
import { sessionAuthorization } from '../session-token'
import { transcribeVoice } from '../voice-service'

jest.mock('../session-token', () => ({ sessionAuthorization: jest.fn() }))

afterEach(() => {
  jest.restoreAllMocks()
})

it('keeps audio on device if no token is available', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch')
  jest.mocked(sessionAuthorization).mockResolvedValueOnce({})
  await expect(transcribeVoice('file:///voice.m4a', new AbortController().signal)).rejects.toMatchObject({
    status: 401,
  })
  expect(fetch).not.toHaveBeenCalled()
})

it('sends a native multipart recording and rejects malformed transcript data', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ text: 42 })))
  jest.mocked(sessionAuthorization).mockResolvedValueOnce({ Authorization: 'Bearer test' })
  await expect(transcribeVoice('file:///voice.m4a', new AbortController().signal)).rejects.toThrow('Invalid transcript')
  const options = fetch.mock.calls[0]?.[1]
  expect(options?.headers).toMatchObject({ Authorization: 'Bearer test' })
  expect(options?.headers).not.toHaveProperty('Content-Type')
  expect(options?.body).toBeInstanceOf(FormData)
})
