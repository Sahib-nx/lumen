import { createMMKV, type MMKV } from 'react-native-mmkv';

export interface KeyValueStorage {
  getString: (key: string) => string | undefined;
  setString: (key: string, value: string) => void;
  getBoolean: (key: string) => boolean | undefined;
  setBoolean: (key: string, value: boolean) => void;
  remove: (key: string) => void;
}

function createMemoryFallback(): KeyValueStorage {
  const map = new Map<string, string | boolean>();
  return {
    getString: (key) => {
      const value = map.get(key);
      return typeof value === 'string' ? value : undefined;
    },
    setString: (key, value) => {
      map.set(key, value);
    },
    getBoolean: (key) => {
      const value = map.get(key);
      return typeof value === 'boolean' ? value : undefined;
    },
    setBoolean: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

let mmkvInstance: MMKV | null = null;
const memoryFallback = createMemoryFallback();

function getMMKV(): MMKV | null {
  if (mmkvInstance) {
    return mmkvInstance;
  }
  try {
    mmkvInstance = createMMKV({ id: 'lumen-storage' });
    return mmkvInstance;
  } catch {
    return null;
  }
}

export const appStorage: KeyValueStorage = {
  getString: (key) => getMMKV()?.getString(key) ?? memoryFallback.getString(key),
  setString: (key, value) => {
    const mmkv = getMMKV();
    if (mmkv) {
      mmkv.set(key, value);
      return;
    }
    memoryFallback.setString(key, value);
  },
  getBoolean: (key) => getMMKV()?.getBoolean(key) ?? memoryFallback.getBoolean(key),
  setBoolean: (key, value) => {
    const mmkv = getMMKV();
    if (mmkv) {
      mmkv.set(key, value);
      return;
    }
    memoryFallback.setBoolean(key, value);
  },
  remove: (key) => {
    const mmkv = getMMKV();
    if (mmkv) {
      mmkv.remove(key);
      return;
    }
    memoryFallback.remove(key);
  },
};
