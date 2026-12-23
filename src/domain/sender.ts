import { discards, exhausted, failedOnce, isDue, onSendError, queueReject, type Item } from './queue.ts';

// Bekleyen kayıtları sırayla gönderir. Depoyu ve ağı dışarıdan alır, bu yüzden tarayıcısız test edilir.
// Geçici sorunda (internet yok, oturum bitti, sunucu hatası) kayıt kuyrukta kalır, sonra yine denenir; sunucu reddederse
// (ör. kişi silinmiş) kayıt düzeltilmek üzere ayrılır.
type Queued = Item & { receipt: string | null; conflict?: boolean };
type Deps<Q> = {
  read: () => Q[];
  save: (queue: Q[]) => void;
  mine: (q: Q) => boolean;
  send: (q: Q) => Promise<unknown>; // hatada status taşıyan bir Error fırlatır
  sendReceipt: (q: Q) => Promise<unknown>;
  now?: () => number;
};
export type Problem<Q> = { kind: 'rejected' | 'delete' | 'receipt'; item: Q; reason: string };

export async function drain<Q extends Queued>({ read, save, mine, send, sendReceipt, now = Date.now }: Deps<Q>): Promise<Problem<Q>[]> {
  const problems: Problem<Q>[] = [];
  const bad = new Set<string>(); // önceki işi gitmeyen kaydın sonraki işi de bu turda gönderilmez: düzenleme eklemeden önce varmasın
  for (const q of read().filter((x) => mine(x) && !x.error)) {
    if (!mine(q)) break; // tur sürerken hesap değişti: kayıt başkasının oturumuyla gitmesin
    if (bad.has(q.body.id)) continue;
    if (!isDue(q, now())) {
      bad.add(q.body.id);
      continue;
    }
    let key = JSON.stringify(q);
    if (!read().some((x) => JSON.stringify(x) === key)) continue; // tur sürerken silinmiş ya da yerine yenisi yazılmış
    const op = q.op ?? 'add';
    try {
      await send(q);
    } catch (err) {
      const { status, message: reason } = err as Error & { status: number };
      const next = onSendError(status);
      if (next === 'stop') break;
      if (next === 'skip') {
        const failed = failedOnce(q, now());
        const before = key;
        key = JSON.stringify(failed);
        save(read().map((x) => (JSON.stringify(x) === before ? failed : x)));
        bad.add(q.body.id);
        if (!exhausted(failed)) continue;
      }
      if (op !== 'delete') {
        const queue = read();
        const item = queue.find((x) => JSON.stringify(x) === key); // bu arada silinmiş ya da değişmiş olabilir
        if (item) save(queueReject(queue, item, reason).map((x) => (x.body.id === q.body.id && x.error ? { ...x, conflict: status === 409 } : x)));
        bad.add(q.body.id);
        problems.push({ kind: 'rejected', item: q, reason });
        continue;
      }
      // Silinecek kayıt zaten yoksa iş olmuş demektir.
      if (status !== 404) problems.push({ kind: 'delete', item: q, reason });
    }
    save(read().filter((x) => JSON.stringify(x) !== key));
    if (q.receipt) await sendReceipt(q).catch((err: Error) => problems.push({ kind: 'receipt', item: q, reason: err.message }));
  }
  return problems;
}

// Kullanıcı bekleyen bir işten vazgeçti.
export const discard = <Q extends Queued>({ read, save, mine }: Pick<Deps<Q>, 'read' | 'save' | 'mine'>, item: Q) =>
  save(read().filter((q) => !(mine(q) && !q.error && discards(item, q))));
