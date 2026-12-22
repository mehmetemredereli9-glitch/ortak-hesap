import { Platform } from 'react-native';
import { BASE } from './api';

// Beklenmeyen hataları sunucuya bildirir. Ad, tutar, adres sorgusu (davet kodu, sıfırlama bağlantısı) gönderilmez.
const sent = new Set<string>();
export function reportError(error: unknown) {
  const e = error instanceof Error ? error : new Error(String(error));
  if (sent.has(e.message) || sent.size >= 5) return; // döngüye giren hata sunucuyu yormasın
  sent.add(e.message);
  const page = Platform.OS === 'web' ? globalThis.location.pathname : Platform.OS;
  fetch(`${BASE}/client-errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: e.message, stack: e.stack, page }) }).catch(() => {});
}

export function watchErrors() {
  if (Platform.OS !== 'web') return;
  window.addEventListener('error', (ev) => ev.error && reportError(ev.error));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));
}
