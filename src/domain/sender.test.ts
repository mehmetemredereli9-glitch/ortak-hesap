import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discard, drain } from './sender.ts';

type Q = { user: string; op?: 'add' | 'edit' | 'delete'; body: { id: string; title?: string; date?: string }; receipt: string | null; error?: string; conflict?: boolean; tries?: number; nextAt?: number };
const job = (op: Q['op'], id: string, more: Partial<Q> = {}): Q => ({ user: 'ben', op, body: { id }, receipt: null, ...more });

// Bellekte duran kuyruk; reply gönderilen işe cevap verir: durum kodu ya da başarı.
function setup(queue: Q[], reply: (q: Q) => number | void = () => {}) {
  const box = { queue, sent: [] as string[], receipts: [] as string[], user: 'ben' };
  const deps = {
    read: () => structuredClone(box.queue),
    save: (q: Q[]) => { box.queue = q; },
    mine: (q: Q) => q.user === box.user,
    send: async (q: Q) => {
      box.sent.push(`${q.op ?? 'add'} ${q.body.id}`);
      const status = reply(q);
      if (typeof status === 'number') throw Object.assign(new Error(`hata ${status}`), { status });
    },
    sendReceipt: async (q: Q) => { box.receipts.push(q.body.id); },
    now: () => 1_000_000,
  };
  return { box, deps };
}
const left = (box: { queue: Q[] }) => box.queue.map((q) => `${q.op ?? 'add'} ${q.body.id}`);

test('internetsiz eklenen harcamanın düzenlemesinden vazgeçmek eklemeyi silmez', () => {
  const { box, deps } = setup([job('add', 'a'), job('edit', 'a'), job('add', 'b')]);
  discard(deps, box.queue[1]);
  assert.deepEqual(left(box), ['add a', 'add b']);
});

test('eklemeden vazgeçince ona bağlı düzenleme de gider; başka hesabın kaydına dokunulmaz', () => {
  const { box, deps } = setup([job(undefined, 'a'), job('edit', 'a'), job('edit', 'a', { user: 'baskasi' }), job('add', 'b')]);
  discard(deps, box.queue[0]);
  assert.deepEqual(box.queue.map((q) => [q.user, q.body.id]), [['baskasi', 'a'], ['ben', 'b']]);
});

test('kayıtlar sırayla gider, giden kuyruktan çıkar, fişi arkasından yüklenir', async () => {
  const { box, deps } = setup([job('add', 'a', { receipt: 'foto' }), job('edit', 'a'), job('delete', 'b')]);
  assert.deepEqual(await drain(deps), []);
  assert.deepEqual([box.sent, box.receipts, box.queue], [['add a', 'edit a', 'delete b'], ['a'], []]);
});

test('internet yoksa hiçbiri kaybolmaz ve deneme sayılmaz', async () => {
  const { box, deps } = setup([job('add', 'a'), job('add', 'b')], () => 0);
  assert.deepEqual(await drain(deps), []);
  assert.deepEqual([box.sent, left(box), box.queue[0].tries], [['add a'], ['add a', 'add b'], undefined]);
});

test('sunucu hatasında kayıt bekler, düzenlemesi ondan önce gitmez, ötekiler gider', async () => {
  const { box, deps } = setup([job('add', 'a'), job('edit', 'a'), job('add', 'b')], (q) => (q.body.id === 'a' ? 500 : undefined));
  await drain(deps);
  assert.deepEqual([box.sent, left(box), box.queue[0].tries], [['add a', 'add b'], ['add a', 'edit a'], 1]);
});

test('reddedilen kayıt silinmez, nedeniyle ayrılır; 409 çakışma diye işaretlenir', async () => {
  const { box, deps } = setup([job('edit', 'a')], () => 409);
  const [p] = await drain(deps);
  assert.deepEqual([p.kind, p.reason, box.queue[0].error, box.queue[0].conflict], ['rejected', 'hata 409', 'hata 409', true]);
  assert.deepEqual([await drain(deps), box.sent.length], [[], 1]); // kullanıcı karar verene kadar yeniden gönderilmez
});

test('zaten silinmiş kaydın silinmesi sorun sayılmaz', async () => {
  const { box, deps } = setup([job('delete', 'a')], () => 404);
  assert.deepEqual([await drain(deps), box.queue], [[], []]);
});

test('gönderim sürerken hesap değişirse kalanlar onun adına gitmez', async () => {
  const { box, deps } = setup([job('add', 'a'), job('add', 'b')], () => { box.user = 'baskasi'; });
  await drain(deps);
  assert.deepEqual(box.sent, ['add a']);
});
