import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharesOf, splitCents, summarize, settle, ledger, parseAmount, parseShare, formatCents, moveShare, type Expense } from './settle.ts';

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
  for (const zero of ['', ' ', '0', '0,00', '0.0', undefined]) assert.equal(parseShare(zero), 0, zero);
  assert.equal(parseShare('12,50'), 1250);
  for (const bad of ['abc', '0,000', '-1']) assert.equal(parseShare(bad), null, bad);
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

// Sabit tohumlu üreteç: kırılan durum her koşuda aynıdır.
function* randoms(seed: number) {
  for (let x = seed; ; ) yield (x = (x * 48271) % 2147483647) / 2147483647;
}

test('rastgele 500 grupta kuruş kaybolmaz: paylar tutara, bakiyeler sıfıra eşit, hesaplaşma herkesi kapatır', () => {
  const r = randoms(2026);
  const int = (min: number, max: number) => min + Math.floor(r.next().value! * (max - min + 1));
  const sum = (x: Iterable<number>) => [...x].reduce((a, b) => a + b, 0);
  for (let round = 0; round < 500; round++) {
    const group = Array.from({ length: int(2, 12) }, (_, i) => ({ id: 'k' + i, name: 'K' + i }));
    const list = Array.from({ length: int(1, 30) }, (_, i) => {
      const payer = group[int(0, group.length - 1)].id;
      if (int(0, 4) === 0) return e('o' + i, int(1, 500_000), payer, [group.find((p) => p.id !== payer)!.id], 'settlement');
      const ids = group.map((p) => p.id).filter(() => int(0, 1) === 1);
      const one = e('h' + i, int(1, 100_000_000), payer, ids.length ? ids : [payer]);
      if (int(0, 1) === 0) return one;
      let left = one.amountCents;
      const shares = one.participantIds.map((_id, n) => {
        const cents = n === one.participantIds.length - 1 ? left : int(0, left);
        left -= cents;
        return cents;
      });
      return { ...one, shares };
    });
    for (const x of list) {
      const shares = [...sharesOf(x).values()];
      assert.equal(sum(shares), x.amountCents);
      assert.ok(shares.every((c) => Number.isInteger(c) && c >= 0));
    }
    const s = summarize(group, list);
    assert.equal(sum([...s.values()].map((v) => v.balance)), 0);
    for (const p of group) assert.equal(sum(ledger(p.id, list).map((row) => row.delta)), s.get(p.id)!.balance);

    // Kayıtların geliş sırası sonucu değiştirmez: internetsiz eklenen geç gelse de bakiye aynıdır.
    assert.deepEqual(summarize(group, [...list].reverse()), s);

    const transfers = settle(s);
    assert.ok(transfers.length < group.length);
    const paid = transfers.map((x, i) => e('t' + i, x.amount, x.from, [x.to], 'settlement'));
    assert.ok([...summarize(group, [...list, ...paid]).values()].every((v) => v.balance === 0));
  }
});

test('sürüklenen pay: toplam kuruşu kuruşuna korunur, kimse eksiye düşmez', () => {
  assert.deepEqual(moveShare([5000, 5000], 0, 7000), [7000, 3000]);
  assert.deepEqual(moveShare([10000, 0, 0], 0, 9999), [9999, 1, 0]); // ötekiler sıfırken eşit dağılır
  assert.deepEqual(moveShare([3334, 3333, 3333], 1, 99999), [0, 10000, 0]);
  for (let total = 1; total < 400; total += 7) for (let to = -5; to <= total + 5; to += 3) {
    const out = moveShare([...splitCents(total, ['a', 'b', 'c', 'd']).values()], 2, to);
    assert.equal(out.reduce((x, y) => x + y, 0), total);
    assert.ok(out.every((x) => x >= 0));
  }
});

test('pay çubuğu: sıfır pay sıfır kalır, elle yazılan paylar toplamı tutmuyorsa da sonuç tutar', () => {
  assert.deepEqual(moveShare([5000, 0, 3333, 1667], 0, 5001), [5001, 0, 3333, 1666]);
  assert.deepEqual(moveShare([2000, 1000, 0], 0, 4000, 10_000), [4000, 6000, 0]);
  assert.deepEqual(moveShare([0, 0, 0], 0, 1000, 10_000), [1000, 4500, 4500]);
});
