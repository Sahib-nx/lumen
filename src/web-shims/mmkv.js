const memory = new Map();

function readStorage(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      return val === null ? undefined : val;
    }
  } catch {
    // Ignore storage errors
  }
  return memory.get(key);
}

function writeStorage(key, value) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // Ignore
  }
  memory.set(key, value);
}

function removeStorage(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
      return;
    }
  } catch {
    // Ignore
  }
  memory.delete(key);
}

export function createMMKV() {
  return {
    getString: (k) => {
      const v = readStorage(k);
      return typeof v === 'string' ? v : undefined;
    },
    set: (k, v) => {
      writeStorage(k, String(v));
    },
    getBoolean: (k) => {
      const v = readStorage(k);
      if (v === 'true' || v === true) return true;
      if (v === 'false' || v === false) return false;
      return undefined;
    },
    remove: (k) => {
      removeStorage(k);
    },
  };
}
