# 0002: İnternetsiz kayıt ve çakışma

**Durum:** kabul edildi

## Sorun

Marketteki kişi çevrimdışı olabilir. Cevabı yolda kaybolan istek yeniden gönderilir; iki kişi aynı kaydı düzenleyebilir.

## Karar

Kimliği cihaz üretir, sunucu aynı kimliği ikinci kez kaydetmez. Her kaydın `Version` alanı vardır: eski sürümle gelen düzenleme 409 alır ve "Gönderilemeyenler"e düşer. Silme de sürümle gider: silen görmeden düzeltilmiş kayıt silinmez, listede kalır ve kullanıcıya söylenir. İlk kaydeden kazanır, ikinci kişi karar verir.

Bir kaydın önceki işi gönderilemediyse sonraki işi de o turda gönderilmez; yoksa düzenleme eklemeden önce varırdı.

İki taraf aynı ödemeyi ayrı ayrı girebilir. Aynı kişiler arasında 7 gün içinde aynı tutarda ödeme varsa ikincisi kaydedilmeden sorulur; kullanıcı ayrı ödeme olduğunu söylerse kaydolur.

## Bedeli

Kullanıcı çakışmayı elle çözer. Alan alan birleştirme yoktur; para kaydında yanlış birleştirme, soru sormaktan kötüdür.

Sürüm göndermeyen eski uygulama (23 Aralık 2026'dan önceki APK) eskisi gibi davranır: silmesi denetlenmez, çift ödemede yalnız 10 dakikaya bakılır.
