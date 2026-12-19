import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onSendError, queueDelete, queueEdit } from './queue.ts';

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
