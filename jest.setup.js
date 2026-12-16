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
