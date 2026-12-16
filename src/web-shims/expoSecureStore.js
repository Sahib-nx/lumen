export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 6;
const store = new Map();

export async function getItemAsync(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(`secure_${key}`);
    }
  } catch {
    // Fallback
  }
  return store.get(key) ?? null;
}

export async function setItemAsync(key, value) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`secure_${key}`, value);
      return;
    }
  } catch {
    // Fallback
  }
  store.set(key, value);
}

export async function deleteItemAsync(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(`secure_${key}`);
      return;
    }
  } catch {
    // Fallback
  }
  store.delete(key);
}
