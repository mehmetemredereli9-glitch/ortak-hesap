# 0004: Hata izleme dış servis olmadan

**Durum:** kabul edildi

## Sorun

Kullanıcı hata aldığında şikâyetini beklemeden bilmek gerekir. Sentry gibi bir servis kullanıcı verisini bir şirkete daha gönderir ve hesap ister.

## Karar

Sunucu hataları tek yerde yakalanır, kullanıcıya kod gösterilir. Uygulama hataları `/client-errors` ile gelir. Sayaçlar bellektedir; `nabiz.yml` bakar ve uyarır.

## Bedeli

Yeniden başlayınca sayaç sıfırlanır, günlük Render'ın sakladığı süreyle sınırlıdır. Birden çok sunucuya geçilirse ya da hata geçmişi gerekirse Sentry eklenmelidir.
