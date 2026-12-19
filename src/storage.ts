import 'expo-sqlite/localStorage/install'; // telefonda localStorage (SQLite üstünde)
import * as SecureStore from 'expo-secure-store';

// Telefonda token şifreli depoda durur. Web karşılığı storage.web.ts.
export const read = (key: string) => SecureStore.getItem(key);
export const write = (key: string, value: string | null) => {
  if (value === null) void SecureStore.deleteItemAsync(key);
  else SecureStore.setItem(key, value);
};

// Grup verisi ve gönderilmemiş kayıtlar. "Ortak cihaz" yalnız web'de var.
export const disk = (): Storage => localStorage;
export const isShared = () => false;
export const setShared = (_: boolean) => {};
