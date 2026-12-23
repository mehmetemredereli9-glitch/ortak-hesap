# 0003: API sürümü: yalnız ekleme

**Durum:** kabul edildi

## Sorun

Telefondaki eski APK güncellenmeyebilir; web her zaman günceldir.

## Karar

Adreste sürüm numarası yoktur. İstek ve cevap alanları yalnız eklenir, silinmez, anlamı değişmez; yeni alan isteğe bağlıdır. Zorunlu bir kırılma olursa `/v2` yolu eskisinin yanında açılır.

## Bedeli

Kullanılmayan alanlar birikir. Kural testle değil gözden geçirmeyle korunur.
