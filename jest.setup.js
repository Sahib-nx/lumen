jest.mock('react-native-mmkv', () => {
  const stores = new Map();
  return {
    createMMKV: (config = { id: 'default' }) => {
      const storeKey = config.id || 'default';
      if (!stores.has(storeKey)) {
        stores.set(storeKey, new Map());
      }
      const data = stores.get(storeKey);
      return {
        getString: (k) => {
          const val = data.get(k);
          return typeof val === 'string' ? val : undefined;
        },
        getBoolean: (k) => {
          const val = data.get(k);
          return typeof val === 'boolean' ? val : undefined;
        },
        getNumber: (k) => {
          const val = data.get(k);
          return typeof val === 'number' ? val : undefined;
        },
        set: (k, v) => {
          data.set(k, v);
        },
        remove: (k) => data.delete(k),
        contains: (k) => data.has(k),
      };
    },
  };
});

jest.mock('@react-native-google-signin/google-signin', () => ({
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  },
  isCancelledResponse: jest.fn(() => false),
  isSuccessResponse: jest.fn(() => false),
  isErrorWithCode: jest.fn(() => false),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
    addEventListener: jest.fn(() => jest.fn()),
  },
  useNetInfo: jest.fn(() => ({ isConnected: true, isInternetReachable: true })),
}));

jest.mock('@react-native-firebase/ai', () => ({
  GoogleAIBackend: jest.fn(),
  getAI: jest.fn(),
  getGenerativeModel: jest.fn(),
  Schema: {
    object: jest.fn((v) => v),
    array: jest.fn((v) => v),
    string: jest.fn(() => ({ type: 'string' })),
    number: jest.fn(() => ({ type: 'number' })),
    integer: jest.fn(() => ({ type: 'integer' })),
    boolean: jest.fn(() => ({ type: 'boolean' })),
    enumString: jest.fn((v) => v),
  },
}));

jest.mock('@react-native-firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(async () => ({ data: () => undefined })),
  getDocs: jest.fn(async () => ({ docs: [] })),
  setDoc: jest.fn(async () => undefined),
  query: jest.fn(),
  limit: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  onSnapshot: jest.fn(() => jest.fn()),
  increment: jest.fn((n) => n),
  serverTimestamp: jest.fn(),
  Timestamp: {
    fromDate: jest.fn((d) => d),
    now: jest.fn(() => new Date()),
  },
  writeBatch: jest.fn(() => ({
    set: jest.fn(),
    delete: jest.fn(),
    commit: jest.fn(async () => undefined),
  })),
}));

jest.mock('@react-native-firebase/app', () => ({
  getApp: jest.fn(),
  getApps: jest.fn(() => []),
}));

jest.mock('@react-native-firebase/app-check', () => ({
  ReactNativeFirebaseAppCheckProvider: jest.fn(),
  initializeAppCheck: jest.fn(),
  getToken: jest.fn(async () => ({ token: 'mock-token' })),
}));

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(),
}));
