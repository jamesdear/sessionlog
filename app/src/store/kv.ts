import { createMMKV } from 'react-native-mmkv';
import { STORE_ID } from './names';

/** Synchronous key-value storage. Reads are ~µs, so cached data renders on the first frame. */
export const kv = createMMKV({ id: STORE_ID });

export function getJSON<T>(key: string): T | undefined {
  const s = kv.getString(key);
  if (s == null) return undefined;
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
}

export function setJSON(key: string, value: unknown) {
  kv.set(key, JSON.stringify(value));
}
