import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharesOf, splitCents, summarize, settle, ledger, parseAmount, formatCents, type Expense } from './settle.ts';

const people = [
  { id: 'ali', name: 'Ali' },
  { id: 'ayse', name: 'Ayşe' },
  { id: 'can', name: 'Can' },
];
const e = (id: string, amountCents: number, payerId: string, participantIds: string[], kind: Expense['kind'] = 'expense'): Expense => ({
  id, title: id, amountCents, payerId, participantIds, kind, method: 'card', date: '2026-12-18', receiptUri: null, category: 'other',
});
const expenses = [
  e('market', 30000, 'ali', ['ali', 'ayse', 'can']),
  e('yemek', 15000, 'ayse', ['ali', 'ayse', 'can']),
  e('taksi', 9000, 'can', ['ayse', 'can']),
];

test('bölüşümde kuruş kaybolmaz', () => {
  const s = splitCents(10000, ['a', 'b', 'c']);
  assert.deepEqual([...s.values()], [3334, 3333, 3333]);
  assert.equal([...s.values()].reduce((x, y) => x + y), 10000);
});

test('örnek grup: ödedi, payı, bakiye', () => {
  const s = summarize(people, expenses);
  assert.deepEqual(s.get('ali'), { paid: 30000, share: 15000, balance: 15000 });
  assert.deepEqual(s.get('ayse'), { paid: 15000, share: 19500, balance: -4500 });
  assert.deepEqual(s.get('can'), { paid: 9000, share: 19500, balance: -10500 });
});

test('hesaplaşma en az transferle kapanır', () => {
  assert.deepEqual(settle(summarize(people, expenses)), [
    { from: 'can', to: 'ali', amount: 10500 },
    { from: 'ayse', to: 'ali', amount: 4500 },
  ]);
});

test('ödendi kaydı bakiyeyi sıfırlar, ödedi/payı değişmez', () => {
  const all = [...expenses, e('o1', 10500, 'can', ['ali'], 'settlement'), e('o2', 4500, 'ayse', ['ali'], 'settlement')];
  const s = summarize(people, all);
  assert.deepEqual([...s.values()].map((x) => x.balance), [0, 0, 0]);
  assert.equal(s.get('ali')!.paid, 30000);
  assert.deepEqual(settle(s), []);
});

test('kişi detayı satır satır bakiyeyi açıklar', () => {
  const rows = ledger('ayse', expenses);
  assert.deepEqual(rows.map((r) => r.delta), [-10000, 10000, -4500]);
  assert.equal(rows.reduce((x, r) => x + r.delta, 0), -4500);
  assert.equal(ledger('ali', expenses).length, 2); // taksiye dahil değil
});

test('tutar okuma ve biçimleme', () => {
  assert.equal(parseAmount('300'), 30000);
  assert.equal(parseAmount('1.250,75'), 125075);
  assert.equal(parseAmount('0,1'), 10);
  assert.equal(parseAmount('12.50'), 1250); // noktalı klavye: 1.250 lira değil
  assert.equal(parseAmount('1250.75'), 125075);
  assert.equal(parseAmount('1.250'), 125000);
  assert.equal(parseAmount('1.250.000'), 125000000);
  for (const bad of ['1.2500', '12.345,6.7', '0.125', '1,250.75', '12.', '.5', '1250.750']) assert.equal(parseAmount(bad), null, bad);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount('1,234'), null);
  assert.equal(formatCents(125075), '1.250,75\u00a0₺');
  assert.equal(formatCents(-4500), '−45,00\u00a0₺');
});

test('tutarla bölme: verilen paylar kullanılır, bakiye doğru', () => {
  const x: Expense = { ...e('kira', 30000, 'ali', ['ali', 'ayse']), shares: [20000, 10000] };
  assert.deepEqual([...sharesOf(x)], [['ali', 20000], ['ayse', 10000]]);
  const s = summarize(people, [x]);
  assert.deepEqual(s.get('ali'), { paid: 30000, share: 20000, balance: 10000 });
  assert.deepEqual(s.get('ayse'), { paid: 0, share: 10000, balance: -10000 });
  // Pay sayısı kişi sayısıyla uyuşmazsa eşit bölünür (eski kayıtlar, bozuk veri).
  assert.deepEqual([...sharesOf({ ...x, shares: [1] }).values()], [15000, 15000]);
});
