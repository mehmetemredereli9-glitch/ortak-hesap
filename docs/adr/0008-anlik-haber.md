# 0008: Anlık haber veri taşımaz

**Durum:** kabul edildi

## Sorun

Başkasının eklediği harcama 15 saniyelik yoklamayla görünüyordu. Kısaltmak herkesin daha çok istek atması demekti.

## Karar

SignalR bağlantısından yalnız "bu grupta bir şey değişti" haberi gider, içinde yalnız grubun kimliği vardır. Uygulama değişen ayları her zamanki adresten, yetki denetimiyle ister. Böylece ikinci bir veri yolu, ikinci bir yetki kuralı ve sıra karışması sorunu doğmaz.

- Haberi kimin alacağına gönderim anında veritabanından bakılır: gruptan çıkarılan ya da oturumu kapatılan cihaz bağlı kalsa da haber almaz.
- İstemciden çağrılabilen yöntem yoktur; bir hesap en çok 10 bağlantı açar.
- Yoklama kaldırılmadı: bağlıyken dakikada bir, bağlantı yoksa 15 saniyede bir sorulur. Eski sürüm uygulama yalnız yoklamayla çalışır.

Testleri: `LiveTests` (yetki, çoklu istemci, çıkarılan üye) ve `e2e/app.spec.ts` (bağlantı engellenince yoklama).

## Bedeli

Bağlantılar tek sunucunun belleğindedir. İkinci sunucu açılırsa Redis gibi bir ara katman gerekir; o güne kadar yoklama açığı kapatır.
