import * as SecureStore from 'expo-secure-store';

// Telefonda token şifreli depoda durur. Web karşılığı storage.web.ts.
export const read = (key: string) => SecureStore.getItem(key);
export const write = (key: string, value: string | null) => {
  if (value === null) void SecureStore.deleteItemAsync(key);
  else SecureStore.setItem(key, value);
};
