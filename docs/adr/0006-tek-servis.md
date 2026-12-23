# 0006: Web ve API tek serviste

**Durum:** kabul edildi

## Sorun

İki ayrı barındırma CORS, iki yayın ve üçüncü taraf çerezi demektir.

## Karar

Tek Docker imajı web dosyalarını kökten, API'yi `/api` altından sunar. Çerez SameSite=Strict olabilir.

## Bedeli

Web ve API ayrı ölçeklenemez; web değişince API de yeniden yayınlanır.
