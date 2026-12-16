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
