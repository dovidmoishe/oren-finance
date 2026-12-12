import { createMMKV } from 'react-native-mmkv'

/** Small JSON key-value persistence for stores. Never holds secrets or session tokens. */
const storage = createMMKV({ id: 'oren' })

export function readJson<T>(key: string): T | undefined {
  try {
    const raw = storage.getString(key)
    return raw ? (JSON.parse(raw) as T) : undefined
  } catch {
    return undefined
  }
}

export function writeJson(key: string, value: unknown) {
  storage.set(key, JSON.stringify(value))
}

export function removeKey(key: string) {
  storage.remove(key)
}
