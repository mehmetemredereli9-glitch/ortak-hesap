// Harcama günü cihazın yerel saatinde seçilir; sunucuya tam zaman (ISO) gider. Gün anahtarı: "2026-12-19".
export const MAX_DAYS_BACK = 365; // sunucu 366 günden eskisini kabul etmez

export const dayKey = (d: Date): string =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

export const dayInRange = (key: string, now: Date): boolean => key <= dayKey(now) && key >= shiftDay(dayKey(now), -MAX_DAYS_BACK);

// Seçilen gün + verilen saat; gelecekte bir zaman çıkarsa (bugün seçildi ama saat ileride) şimdiki zaman.
export function atDay(key: string, time: Date, now: Date): string {
  const [y, m, d] = key.split('-').map(Number);
  const at = new Date(y, m - 1, d, time.getHours(), time.getMinutes(), time.getSeconds());
  return (at > now ? now : at).toISOString();
}
