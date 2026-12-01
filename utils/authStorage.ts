import AsyncStorage from '@react-native-async-storage/async-storage';
import { secureStorage } from './secureStorage';

const AUTH_KEY = 'auth-storage';
const SIGNED_OUT_KEY = 'duqana.signed-out';
let storedWrites: Promise<unknown> = Promise.resolve();

function writeInOrder<T>(write: () => Promise<T>): Promise<T> {
  const next = storedWrites.then(write, write);
  storedWrites = next;
  return next;
}

export const authStorage = {
  async getItem(key: string) {
    if (await AsyncStorage.getItem(SIGNED_OUT_KEY)) return null;
    return secureStorage.getItem(key);
  },
  setItem(key: string, value: string) {
    return writeInOrder(async () => {
      await secureStorage.setItem(key, value);
      if (JSON.parse(value).state?.token) await AsyncStorage.removeItem(SIGNED_OUT_KEY);
    });
  },
  removeItem: secureStorage.removeItem,
};

export function blockStoredSession(): Promise<void> {
  return writeInOrder(async () => {
    const results = await Promise.allSettled([
      AsyncStorage.setItem(SIGNED_OUT_KEY, '1'),
      secureStorage.removeItem(AUTH_KEY),
    ]);
    if (results.every((result) => result.status === 'rejected')) {
      throw new Error('Could not clear the saved session');
    }
  });
}
