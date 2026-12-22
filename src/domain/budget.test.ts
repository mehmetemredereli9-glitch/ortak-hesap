import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetState, monthSpending } from './budget.ts';
import { reportHtml } from './report.ts';
import type { Expense } from './settle.ts';

const e = (amountCents: number, date: Date, kind: Expense['kind'] = 'expense', shares: number[] | null = null): Expense => ({
  id: String(amountCents), title: 'x', amountCents, payerId: 'ali', participantIds: ['ali', 'ayse'], kind, method: 'card', date: date.toISOString(), receiptUri: null, category: 'food', shares,
});

test('ayın harcaması: başka ay ve ödemeler sayılmaz, paylar tutarla bölmeye uyar', () => {
  const r = monthSpending([e(10001, new Date(2026, 11, 1)), e(9000, new Date(2026, 11, 31, 23), 'expense', [1000, 8000]), e(500, new Date(2026, 10, 30)), e(700, new Date(2025, 11, 5)), e(300, new Date(2026, 11, 5), 'settlement')], new Date(2026, 11, 22));
  assert.equal(r.total, 19001);
  assert.deepEqual([...r.shares], [['ali', 6001], ['ayse', 13000]]);
});

test('bütçe durumu', () => {
  assert.equal(budgetState(100, null), null);
  assert.deepEqual(budgetState(7999, 10000), { percent: 80, left: 2001, level: 'ok' });
  assert.equal(budgetState(8000, 10000)?.level, 'near');
  assert.equal(budgetState(10000, 10000)?.level, 'near');
  assert.deepEqual(budgetState(10001, 10000), { percent: 100, left: -1, level: 'over' });
});

test('raporda kullanıcının yazdığı kod çalışmaz', () => {
  const html = reportHtml('<script>1</script>', 'a', [['b', '"c"']], [{ title: 't', head: ['h'], rows: [["<img src=x onerror='1'>"]] }, { title: 'boş', head: [], rows: [] }], 'tr');
  assert.ok(!html.includes('<script>') && !html.includes('<img') && !html.includes('boş'));
});
