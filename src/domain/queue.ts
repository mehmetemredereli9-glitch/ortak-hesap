// Bekleyen (internetsiz) kayıt gönderilemeyince ne yapılacağı. status 0: sunucuya hiç ulaşılamadı.
// stop: hiçbiri gitmez, kuyruk olduğu gibi kalır (internet yok, oturum bitti, çok sık istek).
// skip: sunucu bu kayıtta hata verdi; kayıt kalır, sıradaki denenir (bozuk bir kayıt diğerlerini tutmasın).
// drop: sunucu kaydı kabul etmedi (ör. kişi silinmiş); tekrar denemek boşuna, kullanıcıya söylenir.
export function onSendError(status: number): 'stop' | 'skip' | 'drop' {
  if (status === 0 || status === 401 || status === 408 || status === 429) return 'stop';
  return status >= 500 ? 'skip' : 'drop';
}
