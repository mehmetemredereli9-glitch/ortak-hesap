# 0004: Hata izleme dış servis olmadan

**Durum:** kabul edildi

## Sorun

Kullanıcı hata aldığında şikâyetini beklemeden bilmek gerekir. Sentry gibi bir servis kullanıcı verisini bir şirkete daha gönderir ve hesap ister.

## Karar

Sunucu hataları tek yerde yakalanır, kullanıcıya kod gösterilir. Uygulama hataları `/client-errors` ile gelir. İkisi de `ErrorLogs` tablosuna yazılır ve 30 gün saklanır. Sayaçlar bellektedir; `nabiz.yml` bakar ve uyarır.

## Bedeli

Yeniden başlayınca sayaç sıfırlanır. Hata dışındaki günlükler Render'ın sakladığı süreyle sınırlıdır. Veritabanı çalışmazken oluşan hatalar tabloya yazılamaz, yalnız Render günlüğünde kalır. Hataların gruplanması ya da anlık uyarı gerekirse Sentry eklenmelidir.
