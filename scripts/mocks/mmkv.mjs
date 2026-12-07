// In-memory stand-in for react-native-mmkv.
export function createMMKV() {
  const m = new Map();
  return {
    getString: (k) => m.get(k),
    set: (k, v) => void m.set(k, v),
    remove: (k) => void m.delete(k),
    getAllKeys: () => [...m.keys()],
  };
}
