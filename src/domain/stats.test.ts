import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakdown, changePercent, niceTicks, periodLabel, periodTotals, running, startOf } from './stats.ts';
import type { Category, Expense } from './settle.ts';

const at = (y: number, m: number, d: number) => new Date(y, m, d, 12).toISOString();
const e = (id: string, amountCents: number, date: string, category: Category, payerId = 'ali', kind: Expense['kind'] = 'expense'): Expense => ({
  id, title: id, amountCents, payerId, participantIds: ['ali', 'ayse'], kind, method: 'card', date, receiptUri: null, category,
});
const now = new Date(2026, 11, 18, 12); // Perşembe
const expenses = [
  e('market', 30000, at(2026, 11, 14), 'market'), // Pazartesi, bu hafta
  e('fatura', 12000, at(2026, 11, 13), 'bills', 'ayse'), // Pazar, geçen hafta
  e('kasim', 10000, at(2026, 10, 20), 'food'),
  e('odeme', 5000, at(2026, 11, 15), 'other', 'ayse', 'settlement'), // sayılmaz
];

test('hafta pazartesi başlar', () => {
  assert.equal(startOf(now, 'week').getDate(), 14);
  assert.equal(startOf(new Date(2026, 11, 13, 12), 'week').getDate(), 7);
});

test('aylık toplamlar, ödeme kayıtları hariç', () => {
  assert.deepEqual(periodTotals(expenses, 'month', 3, now).map((t) => t.total), [0, 10000, 42000]);
});

test('haftalık toplamlar', () => {
  assert.deepEqual(periodTotals(expenses, 'week', 2, now).map((t) => t.total), [12000, 30000]);
});

test('dönem dökümü', () => {
  const b = breakdown(expenses, 'month', startOf(now, 'month'));
  assert.equal(b.total, 42000);
  assert.equal(b.count, 2);
  assert.equal(b.biggest?.id, 'market');
  assert.deepEqual(b.byCategory, [['market', 30000], ['bills', 12000]]);
  assert.deepEqual(b.byPayer, [['ali', 30000], ['ayse', 12000]]);
});

test('etiketler ve yüzde değişim', () => {
  assert.equal(periodLabel(startOf(now, 'month'), 'month'), 'Aralık 2026');
  assert.equal(periodLabel(startOf(now, 'week'), 'week'), '14 Ara – 20 Ara');
  assert.equal(periodLabel(new Date(2026, 7, 1), 'month', true), 'Ağu');
  assert.equal(changePercent(42000, 10000), 320);
  assert.equal(changePercent(100, 0), null);
});

test('grafik kılavuzu yuvarlak, en büyük değeri kapsar, 5 çizgiyi geçmez', () => {
  assert.deepEqual(niceTicks(112000), [0, 50000, 100000, 150000]);
  for (const max of [0, 1, 99, 100, 101, 45000, 100000, 999999, 123456789]) {
    const ticks = niceTicks(max);
    assert.ok(ticks.length >= 2 && ticks.length <= 5 && ticks.at(-1)! >= max, String(max));
  }
});

test('biriken harcama gün gün artar, gelecek gün yazılmaz; yılda ay ay', () => {
  const week = running(expenses, 'week', startOf(now, 'week'), now);
  assert.deepEqual(week.map((x) => x.value), [30000, 30000, 30000, 30000, 30000]); // pazartesi–cuma
  assert.equal(week[0].label, '14 Ara');
  const november = running(expenses, 'month', new Date(2026, 10, 1), now);
  assert.equal(november.length, 30);
  assert.deepEqual([november[18].value, november[19].value, november[29].value], [0, 10000, 10000]);
  const year = running(expenses, 'year', startOf(now, 'year'), now);
  assert.deepEqual([year.length, year[9].value, year[10].value, year[11].value], [12, 0, 10000, 52000]);
});

test('yıl dönemi: başı, adı ve toplamı', () => {
  assert.equal(periodLabel(startOf(now, 'year'), 'year'), '2026');
  assert.deepEqual(periodTotals([...expenses, e('eski', 700, at(2025, 5, 1), 'rent')], 'year', 2, now).map((x) => x.total), [700, 52000]);
});
