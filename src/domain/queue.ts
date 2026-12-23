// Bekleyen (internetsiz) kayıt gönderilemeyince ne yapılacağı. status 0: sunucuya hiç ulaşılamadı.
// stop: hiçbiri gitmez, kuyruk olduğu gibi kalır (internet yok, oturum bitti, çok sık istek).
// skip: sunucu bu kayıtta hata verdi; kayıt kalır, sıradaki denenir (bozuk bir kayıt diğerlerini tutmasın).
// drop: sunucu kaydı kabul etmedi (ör. kişi silinmiş); aynısını tekrar göndermek boşuna, kullanıcı düzeltene kadar ayrılır.
export function onSendError(status: number): 'stop' | 'skip' | 'drop' {
  if (status === 0 || status === 401 || status === 408 || status === 429) return 'stop';
  return status >= 500 ? 'skip' : 'drop';
}

// Sunucu hatası (5xx) alan kayıt sonsuza dek denenmez: araları 1, 2, 4… en çok 60 dakika açılır, 8. hatadan sonra
// (yaklaşık 2 saat) kullanıcıya bırakılır. İnternet yokken deneme sayılmaz; o hâlde kuyruk süresiz bekler.
export const MAX_TRIES = 8;
const MAX_WAIT = 3_600_000;
export const exhausted = (q: { tries?: number }) => (q.tries ?? 0) >= MAX_TRIES;
export const failedOnce = <T extends Item>(q: T, now: number): T => {
  const tries = (q.tries ?? 0) + 1;
  return { ...q, tries, nextAt: now + Math.min(MAX_WAIT, 60_000 * 2 ** (tries - 1)) };
};
// Saat geri alınmışsa kayıt günlerce beklemesin: en uzun bekleyişten uzak zaman geçersizdir.
export const isDue = (q: { nextAt?: number }, now: number) => !q.nextAt || now >= q.nextAt || q.nextAt - now > MAX_WAIT;

// Kuyruğa düzenleme ve silme ekler. Bekleyen eklemenin kendisi değiştirilmez: sunucu onu almış ama cevabı yolda
// kaybolmuş olabilir, o zaman aynı kimlikli yeni gövdeyi görmezden gelir ve değişiklik sessizce kaybolurdu.
export type Item = { op?: 'add' | 'edit' | 'delete'; body: { id: string; date?: string }; error?: string; tries?: number; nextAt?: number };
const sameEdit = (id: string) => (q: Item) => q.body.id === id && q.op === 'edit';

// Aynı kayda önceki bekleyen düzenleme varsa yerini alır.
// Boş tarih "değişmedi" demek: önceki düzenlemenin değiştirdiği tarih kaybolmaz.
export const queueEdit = <T extends Item>(queue: T[], edit: T): T[] => {
  const before = queue.find(sameEdit(edit.body.id));
  return [...queue.filter((q) => q !== before), before && !edit.body.date ? { ...edit, body: { ...edit.body, date: before.body.date } } : edit];
};

// Kaydın bekleyen her işi silmeyle yer değiştirir; sunucuya hiç gitmemişse silme 404 alır, o da "silinmiş" sayılır.
export const queueDelete = <T extends Item>(queue: T[], del: T): T[] => [...queue.filter((q) => q.body.id !== del.body.id), del];

// Vazgeçilen iş q'yu da götürür mü? Düzenlemeden ya da silmeden vazgeçmek eklemeyi silmez; eklemeden vazgeçince ona bağlı işler de gider.
export const discards = (dropped: Item, q: Item) => q.body.id === dropped.body.id && ((dropped.op ?? 'add') === 'add' || q.op === dropped.op);

// Sunucunun kabul etmediği iş silinmez, nedeni yazılıp ayrılır. Eklemenin bekleyen düzenlemesi varsa eklemeye işlenir:
// sunucu eklemeyi kesin reddetti, kullanıcı kaydın son hâlini düzeltmeli.
export const queueReject = <T extends Item>(queue: T[], item: T, error: string): T[] => {
  const isAdd = (item.op ?? 'add') === 'add';
  const edit = isAdd ? queue.find(sameEdit(item.body.id)) : undefined;
  return queue
    .filter((q) => q !== edit)
    .map((q) => (q.body.id === item.body.id && q.op === item.op ? { ...q, error, body: edit ? { ...q.body, ...edit.body, date: edit.body.date || q.body.date } : q.body } : q));
};

// Kullanıcı reddedilen eklemeyi düzeltti: yeni hâliyle yeniden gönderilir. Boş tarih: tarih değişmedi.
export const queueFix = <T extends Item>(queue: T[], body: T['body']): T[] =>
  queue.map((q) => (q.error && q.body.id === body.id && (q.op ?? 'add') === 'add' ? { ...q, error: undefined, tries: undefined, nextAt: undefined, body: { ...q.body, ...body, date: body.date || q.body.date } } : q));
