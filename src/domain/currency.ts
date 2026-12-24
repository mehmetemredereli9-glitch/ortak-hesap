// Döviz: harcama başka parayla ödendiyse tutar, kaydederken girilen kurla ₺'ye çevrilir. Bakiye her zaman ₺ üzerindendir.
import type { Expense } from './settle';

// api/OrtakHesap.Api/Expenses/ExpenseService.cs içindeki listeyle aynı; TRY dövizsiz demektir.
export const CURRENCIES = { TRY: '₺', USD: '$', EUR: '€', GBP: '£', CHF: 'CHF', SEK: 'SEK', GEL: '₾', AZN: '₼' } as const;
export type Currency = keyof typeof CURRENCIES;
export const MAX_RATE_E4 = 100_000_000;

// Kur 10.000 ile çarpılmış tam sayıdır: "41,2575" → 412575. En çok 4 ondalık; geçersiz ya da sıfır ise null.
export function parseRate(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,5}([.,]\d{1,4})?$/.test(t)) return null;
  const [whole, part = ''] = t.split(/[.,]/);
  const rate = Number(whole) * 10_000 + Number(part.padEnd(4, '0'));
  return rate > 0 && rate <= MAX_RATE_E4 ? rate : null;
}

// Kur yazılışı: en az 2, en çok 4 ondalık.
export const rateText = (rateE4: number) => `${Math.floor(rateE4 / 10_000)},${String(rateE4 % 10_000).padStart(4, '0').replace(/0{1,2}$/, '')}`;

// ₺ karşılığı (kuruş), yarım kuruş yukarı. BigInt: çarpım JS'in güvenli tam sayı sınırını aşabilir. Sunucu aynı hesabı yapıp denetler.
export const toLira = (cents: number, rateE4: number) => Number((BigInt(cents) * BigInt(rateE4) + BigInt(5000)) / BigInt(10_000));

// "20,00 $ × 41,25"; harcama ₺ ise null.
export function foreignText(e: Pick<Expense, 'currency' | 'originalCents' | 'rateE4'>): string | null {
  if (!e.currency || e.currency === 'TRY' || !e.originalCents || !e.rateE4) return null;
  const whole = Math.floor(e.originalCents / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${whole},${String(e.originalCents % 100).padStart(2, '0')}\u00a0${CURRENCIES[e.currency as Currency] ?? e.currency} × ${rateText(e.rateE4)}`;
}

// Bu gruptaki son kur: aynı gezide her harcamada yeniden yazılmasın.
export const lastRate = (expenses: Pick<Expense, 'currency' | 'rateE4' | 'date'>[], currency: string): number | null =>
  expenses.filter((e) => e.currency === currency && e.rateE4).sort((a, b) => b.date.localeCompare(a.date))[0]?.rateE4 ?? null;
