// Sunucunun ölçüm özeti (/api/health/metrics) ve ondan çıkarılan hata payı.
export type Slot = { at: string; requests: number; errors: number; p50Ms: number; p95Ms: number };

export const TARGET = 99.5; // istek başarı hedefi, yüzde (docs/isletim.md)

// Hata payı: hedef %99,5 ise her 1000 istekte 5 hata "harcanabilir". left: kalan payın yüzdesi; hiç istek yoksa tamdır.
export function errorBudget(history: Slot[]) {
  const requests = history.reduce((sum, x) => sum + x.requests, 0);
  const errors = history.reduce((sum, x) => sum + x.errors, 0);
  // Az istekte tek hata payın tamamını bitirmesin: en az 1000 istek sayılır.
  const allowed = Math.max(requests, 1000) * (1 - TARGET / 100);
  return {
    requests, errors,
    success: requests ? Math.floor((1 - errors / requests) * 10_000) / 100 : 100,
    left: errors === 0 ? 100 : Math.max(0, Math.round((1 - errors / allowed) * 100)),
  };
}

// Son 24 saat, saat saat. İstek gelmeyen saat boş durur. p95: saatin en yavaş on dakikasınınki.
export function hourly(history: Slot[], now = new Date()) {
  return Array.from({ length: 24 }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - 23 + i);
    const list = history.filter((x) => { const d = new Date(x.at).getTime() - start.getTime(); return d >= 0 && d < 3_600_000; });
    return { start, requests: list.reduce((sum, x) => sum + x.requests, 0), errors: list.reduce((sum, x) => sum + x.errors, 0), p95: Math.max(0, ...list.map((x) => x.p95Ms)) };
  });
}
