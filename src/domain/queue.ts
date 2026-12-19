// Bekleyen (internetsiz) kayıt gönderilemeyince ne yapılacağı. status 0: sunucuya hiç ulaşılamadı.
// stop: hiçbiri gitmez, kuyruk olduğu gibi kalır (internet yok, oturum bitti, çok sık istek).
// skip: sunucu bu kayıtta hata verdi; kayıt kalır, sıradaki denenir (bozuk bir kayıt diğerlerini tutmasın).
// drop: sunucu kaydı kabul etmedi (ör. kişi silinmiş); tekrar denemek boşuna, kullanıcıya söylenir.
export function onSendError(status: number): 'stop' | 'skip' | 'drop' {
  if (status === 0 || status === 401 || status === 408 || status === 429) return 'stop';
  return status >= 500 ? 'skip' : 'drop';
}

// Kuyruğa düzenleme ve silme ekler. Bekleyen eklemenin kendisi değiştirilmez: sunucu onu almış ama cevabı yolda
// kaybolmuş olabilir, o zaman aynı kimlikli yeni gövdeyi görmezden gelir ve değişiklik sessizce kaybolurdu.
type Item = { op?: 'add' | 'edit' | 'delete'; body: { id: string } };
const sameEdit = (id: string) => (q: Item) => q.body.id === id && q.op === 'edit';

// Aynı kayda önceki bekleyen düzenleme varsa yerini alır.
export const queueEdit = <T extends Item>(queue: T[], edit: T): T[] => [...queue.filter((q) => !sameEdit(edit.body.id)(q)), edit];

// Kaydın bekleyen her işi silmeyle yer değiştirir; sunucuya hiç gitmemişse silme 404 alır, o da "silinmiş" sayılır.
export const queueDelete = <T extends Item>(queue: T[], del: T): T[] => [...queue.filter((q) => q.body.id !== del.body.id), del];
