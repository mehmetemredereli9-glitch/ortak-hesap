import 'expo-sqlite/localStorage/install'; // telefonda localStorage (SQLite üstünde)
import * as SecureStore from 'expo-secure-store';

// Telefonda token şifreli depoda durur. Web karşılığı storage.web.ts.
// Silme, boş yazıyla yapılır: kütüphanenin silmesi arka planda bitiyor, hemen ardından yazılan yeni değeri silebilirdi.
export const read = (key: string) => SecureStore.getItem(key) || null;
export const write = (key: string, value: string | null) => SecureStore.setItem(key, value ?? '');

// Grup verisi ve gönderilmemiş kayıtlar. "Ortak cihaz" yalnız web'de var.
export const disk = (): Storage => localStorage;
export const isShared = () => false;
export const setShared = (_: boolean) => {};
