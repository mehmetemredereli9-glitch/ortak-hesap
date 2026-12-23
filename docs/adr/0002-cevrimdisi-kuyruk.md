# 0002: İnternetsiz kayıt ve çakışma

**Durum:** kabul edildi

## Sorun

Marketteki kişi çevrimdışı olabilir. Cevabı yolda kaybolan istek yeniden gönderilir; iki kişi aynı kaydı düzenleyebilir.

## Karar

Kimliği cihaz üretir, sunucu aynı kimliği ikinci kez kaydetmez. Her kaydın `Version` alanı vardır: eski sürümle gelen düzenleme 409 alır ve "Gönderilemeyenler"e düşer. İlk kaydeden kazanır, ikinci kişi karar verir; sessizce ezilen veri olmaz.

## Bedeli

Kullanıcı çakışmayı elle çözer. Alan alan birleştirme yoktur; para kaydında yanlış birleştirme, soru sormaktan kötüdür.
