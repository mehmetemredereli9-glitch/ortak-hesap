# 0002: İnternetsiz kayıt ve çakışma

**Durum:** kabul edildi

## Sorun

Marketteki kişi çevrimdışı olabilir. Cevabı yolda kaybolan istek yeniden gönderilir; iki kişi aynı kaydı düzenleyebilir.

## Karar

Kimliği cihaz üretir, sunucu aynı kimliği ikinci kez kaydetmez. Her kaydın `Version` alanı vardır: eski sürümle gelen düzenleme 409 alır ve "Gönderilemeyenler"e düşer. Silme de sürümle gider: silen görmeden düzeltilmiş kayıt silinmez, listede kalır ve kullanıcıya söylenir. İlk kaydeden kazanır, ikinci kişi karar verir.

Bir kaydın önceki işi gönderilemediyse sonraki işi de o turda gönderilmez; yoksa düzenleme eklemeden önce varırdı.

İki taraf aynı ödemeyi ayrı ayrı girebilir. Aynı kişiler arasında 7 gün içinde aynı tutarda ödeme varsa ikincisi kaydedilmeden sorulur; kullanıcı ayrı ödeme olduğunu söylerse kaydolur.

Sunucu hatası (5xx) alan kayıt araları açılarak en çok 8 kez, yaklaşık 2 saat denenir; sonra kullanıcıya bırakılır. İnternet yokken deneme sayılmaz, kuyruk süresiz bekler.

Birbirinden ayrı kayıtlar çakışmaz: bakiye saklanmayıp hesaplandığı için ([0001](0001-kurus-ve-hesaplanan-bakiye.md)) geç gelen harcama ile o arada değişen ödeme birlikte sayılır. Bütün durumlar: [mimari.md](../mimari.md#internetsizken-başkası-değişiklik-yaparsa).

## Bedeli

Kullanıcı çakışmayı elle çözer. Alan alan birleştirme yoktur; para kaydında yanlış birleştirme, soru sormaktan kötüdür.

Cihazda bekleyen eklemenin düzenlemesi ve silmesi sürüm 0 ile gider: ekleme sunucuya ulaşıp yalnız cevabı kaybolmuşsa, o arada başkasının yaptığı düzeltme ezilmez. Kimlik form açılınca üretilir; aynı form yeniden gönderilirse ikinci kayıt açılmaz.

Sürüm göndermeyen eski uygulama (23 Aralık 2026'dan önceki APK) eskisi gibi davranır: silmesi denetlenmez, çift ödemede yalnız 10 dakikaya bakılır.
