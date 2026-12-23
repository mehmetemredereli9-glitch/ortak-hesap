// Bekleyen (internetsiz) kayıt gönderilemeyince ne yapılacağı. status 0: sunucuya hiç ulaşılamadı.
// stop: hiçbiri gitmez, kuyruk olduğu gibi kalır (internet yok, oturum bitti, çok sık istek).
// skip: sunucu bu kayıtta hata verdi; kayıt kalır, sıradaki denenir (bozuk bir kayıt diğerlerini tutmasın).
// drop: sunucu kaydı kabul etmedi (ör. kişi silinmiş); aynısını tekrar göndermek boşuna, kullanıcı düzeltene kadar ayrılır.
export function onSendError(status: number): 'stop' | 'skip' | 'drop' {
  if (status === 0 || status === 401 || status === 408 || status === 429) return 'stop';
  return status >= 500 ? 'skip' : 'drop';
}

// Kuyruğa düzenleme ve silme ekler. Bekleyen eklemenin kendisi değiştirilmez: sunucu onu almış ama cevabı yolda
// kaybolmuş olabilir, o zaman aynı kimlikli yeni gövdeyi görmezden gelir ve değişiklik sessizce kaybolurdu.
type Item = { op?: 'add' | 'edit' | 'delete'; body: { id: string; date?: string }; error?: string };
const sameEdit = (id: string) => (q: Item) => q.body.id === id && q.op === 'edit';

// Aynı kayda önceki bekleyen düzenleme varsa yerini alır.
// Boş tarih "değişmedi" demek: önceki düzenlemenin değiştirdiği tarih kaybolmaz.
export const queueEdit = <T extends Item>(queue: T[], edit: T): T[] => {
  const before = queue.find(sameEdit(edit.body.id));
  return [...queue.filter((q) => q !== before), before && !edit.body.date ? { ...edit, body: { ...edit.body, date: before.body.date } } : edit];
};

// Kaydın bekleyen her işi silmeyle yer değiştirir; sunucuya hiç gitmemişse silme 404 alır, o da "silinmiş" sayılır.
export const queueDelete = <T extends Item>(queue: T[], del: T): T[] => [...queue.filter((q) => q.body.id !== del.body.id), del];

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
  queue.map((q) => (q.error && q.body.id === body.id && (q.op ?? 'add') === 'add' ? { ...q, error: undefined, body: { ...q.body, ...body, date: body.date || q.body.date } } : q));
