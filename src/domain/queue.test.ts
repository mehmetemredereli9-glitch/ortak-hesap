import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onSendError, queueDelete, queueEdit, queueFix, queueReject } from './queue.ts';

test('bekleyen kayıt yalnız sunucu gerçekten reddederse atılır', () => {
  for (const s of [0, 401, 408, 429]) assert.equal(onSendError(s), 'stop', String(s));
  for (const s of [500, 502, 503]) assert.equal(onSendError(s), 'skip', String(s));
  for (const s of [400, 403, 404, 409]) assert.equal(onSendError(s), 'drop', String(s));
});

test('bekleyen eklemenin düzenlenmesi eklemeyi değiştirmez, arkasına eklenir', () => {
  const add = { op: 'add' as const, body: { id: 'a', amount: 100 } };
  const other = { op: 'edit' as const, body: { id: 'b', amount: 1 } };
  const one = queueEdit([add, other], { op: 'edit', body: { id: 'a', amount: 150 } });
  assert.deepEqual(one.map((q) => [q.op, q.body.id, q.body.amount]), [['add', 'a', 100], ['edit', 'b', 1], ['edit', 'a', 150]]);
  const two = queueEdit(one, { op: 'edit', body: { id: 'a', amount: 200 } });
  assert.deepEqual(two.map((q) => [q.op, q.body.id, q.body.amount]), [['add', 'a', 100], ['edit', 'b', 1], ['edit', 'a', 200]]);
});

test('bekleyen eklemenin silinmesi sunucuya silme gönderir (ekleme oraya ulaşmış olabilir)', () => {
  const q = [{ op: 'add' as const, body: { id: 'a' } }, { op: 'edit' as const, body: { id: 'a' } }, { body: { id: 'b' } }];
  assert.deepEqual(queueDelete<{ op?: 'add' | 'edit' | 'delete'; body: { id: string } }>(q, { op: 'delete', body: { id: 'a' } }).map((x) => [x.op, x.body.id]), [[undefined, 'b'], ['delete', 'a']]);
});

test('reddedilen ekleme son hâliyle saklanır, düzeltilince yeniden gönderilir', () => {
  type Q = { op?: 'add' | 'edit' | 'delete'; body: { id: string; date?: string; amount: number }; error?: string };
  const add: Q = { op: 'add', body: { id: 'a', date: 'd1', amount: 100 } };
  const other: Q = { op: 'add', body: { id: 'b', date: 'd2', amount: 5 } };
  const rejected = queueReject<Q>([add, other, { op: 'edit', body: { id: 'a', date: '', amount: 150 } }], add, 'kişi yok');
  assert.deepEqual(rejected, [{ op: 'add', body: { id: 'a', date: 'd1', amount: 150 }, error: 'kişi yok' }, other]);
  const fixed = queueFix<Q>(rejected, { id: 'a', date: '', amount: 170 });
  assert.deepEqual(fixed[0].body, { id: 'a', date: 'd1', amount: 170 });
  assert.equal(fixed[0].error, undefined);
  assert.deepEqual(fixed[1], other);
});

test('reddedilen düzenleme bekleyen eklemeleri etkilemez', () => {
  type Q = { op?: 'add' | 'edit' | 'delete'; body: { id: string; amount: number }; error?: string };
  const edit: Q = { op: 'edit', body: { id: 'a', amount: 2 } };
  assert.deepEqual(queueReject<Q>([{ op: 'add', body: { id: 'b', amount: 1 } }, edit], edit, 'değişti'), [{ op: 'add', body: { id: 'b', amount: 1 } }, { ...edit, error: 'değişti' }]);
});

test('ikinci düzenleme tarihi değiştirmediyse ilk düzenlemenin tarihi korunur', () => {
  type Q = { op: 'edit'; body: { id: string; date?: string; amount: number } };
  const first: Q = { op: 'edit', body: { id: 'a', date: 'd2', amount: 1 } };
  assert.deepEqual(queueEdit([first], { op: 'edit', body: { id: 'a', date: '', amount: 2 } }), [{ op: 'edit', body: { id: 'a', date: 'd2', amount: 2 } }]);
  assert.equal(queueEdit([first], { op: 'edit', body: { id: 'a', date: 'd3', amount: 2 } })[0].body.date, 'd3');
});
