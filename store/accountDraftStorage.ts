import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StateStorage } from 'zustand/middleware';
import type { User } from './authStore';

export const draftAccountKey = (user: User | null | undefined): string | null =>
  user?._id && user.shop?._id ? JSON.stringify([user.shop._id, user._id]) : null;

let activeAccount: string | null = null;

export function setDraftAccount(account: string | null) {
  activeAccount = account;
}

export const accountDraftStorage: StateStorage = {
  async getItem(name) {
    const account = activeAccount;
    if (!account) return null;
    const value = await AsyncStorage.getItem(`${name}:v2:${account}`);
    return account === activeAccount ? value : null;
  },
  setItem(name, value) {
    const account = activeAccount;
    return account ? AsyncStorage.setItem(`${name}:v2:${account}`, value) : undefined;
  },
  removeItem(name) {
    const account = activeAccount;
    return account ? AsyncStorage.removeItem(`${name}:v2:${account}`) : undefined;
  },
};
