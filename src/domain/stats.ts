// Haftalık/aylık istatistik. Yalnız gerçek harcamalar sayılır; "Ödendi" kayıtları (settlement) harcama değildir.
import { sharesOf, type Category, type Expense, type PaymentMethod } from './settle.ts';

export type Period = 'week' | 'month' | 'year';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const englishMonths = () => { MONTHS.splice(0, 12, ...EN_MONTHS); }; // açılışta bir kez (i18n.ts)
const mon = (d: Date) => MONTHS[d.getMonth()].slice(0, 3);

// Yerel saatle dönem başı; hafta pazartesi başlar.
export function startOf(d: Date, p: Period): Date {
  if (p === 'year') return new Date(d.getFullYear(), 0, 1);
  return p === 'month'
    ? new Date(d.getFullYear(), d.getMonth(), 1)
    : new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
}

export function shift(d: Date, p: Period, n: number): Date {
  if (p === 'year') return new Date(d.getFullYear() + n, 0, 1);
  return p === 'month'
    ? new Date(d.getFullYear(), d.getMonth() + n, 1)
    : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n);
}

const inPeriod = (e: Expense, p: Period, start: Date) =>
  e.kind === 'expense' && startOf(new Date(e.date), p).getTime() === start.getTime();

// Son `count` dönem, eskiden yeniye; sonuncusu içinde bulunulan dönem.
export function periodTotals(expenses: Expense[], p: Period, count: number, now = new Date()) {
  const current = startOf(now, p);
  return Array.from({ length: count }, (_, i) => {
    const start = shift(current, p, i - count + 1);
    const total = expenses.filter((e) => inPeriod(e, p, start)).reduce((sum, e) => sum + e.amountCents, 0);
    return { start, total };
  });
}

const desc = <K>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1]);
const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v);

export function breakdown(expenses: Expense[], p: Period, start: Date) {
  const list = expenses.filter((e) => inPeriod(e, p, start));
  const byCategory = new Map<Category, number>();
  const byPayer = new Map<string, number>();
  const byMethod = new Map<PaymentMethod, number>();
  const byShare = new Map<string, number>(); // kimin payına ne düştü
  let biggest: Expense | null = null;
  for (const e of list) {
    add(byCategory, e.category, e.amountCents);
    add(byPayer, e.payerId, e.amountCents);
    add(byMethod, e.method, e.amountCents);
    for (const [id, cents] of sharesOf(e)) add(byShare, id, cents);
    if (!biggest || e.amountCents > biggest.amountCents) biggest = e;
  }
  return {
    total: list.reduce((sum, e) => sum + e.amountCents, 0),
    count: list.length,
    biggest,
    byCategory: desc(byCategory),
    byPayer: desc(byPayer),
    byMethod: desc(byMethod),
    byShare: desc(byShare),
  };
}

export function periodLabel(start: Date, p: Period, short = false): string {
  if (p === 'year') return String(start.getFullYear());
  if (p === 'month') return short ? mon(start) : `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
  if (short) return `${start.getDate()} ${mon(start)}`;
  const end = shift(start, 'week', 1);
  end.setDate(end.getDate() - 1);
  return `${start.getDate()} ${mon(start)} – ${end.getDate()} ${mon(end)}`;
}

// Dönem başından biriken harcama: hafta ve ayda gün gün, yılda ay ay. Gelecek günler yazılmaz.
export function running(expenses: Expense[], p: Period, start: Date, now = new Date()) {
  const list = expenses.filter((e) => inPeriod(e, p, start)).map((e) => ({ at: new Date(e.date), cents: e.amountCents }));
  const year = p === 'year';
  const end = shift(start, p, 1);
  const points: { label: string; value: number }[] = [];
  for (let i = 0; ; i++) {
    const from = year ? shift(start, 'month', i) : new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (from >= end || from > now) return points;
    const to = year ? shift(from, 'month', 1) : new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    points.push({ label: year ? MONTHS[from.getMonth()] : `${from.getDate()} ${mon(from)}`, value: list.reduce((sum, e) => sum + (e.at < to ? e.cents : 0), 0) });
  }
}

// Yüzde değişim; önceki dönem 0 ise anlamsız olduğu için null.
export const changePercent = (current: number, previous: number) =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;

// Grafiğin yuvarlak kılavuz değerleri (kuruş), 0 dahil en çok 5 çizgi: 1.120 ₺ için 0, 500, 1.000, 1.500.
export function niceTicks(max: number): number[] {
  const rough = Math.max(max, 100) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  return Array.from({ length: Math.ceil(Math.max(max, 100) / step) + 1 }, (_, i) => i * step);
}
