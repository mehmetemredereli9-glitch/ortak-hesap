# 0001: Tutar kuruş, bakiye saklanmaz

**Durum:** kabul edildi

## Sorun

Ondalık sayıyla toplama kuruş kaybettirir; saklanan bakiye ise harcamalarla uyuşmaz hâle gelebilir.

## Karar

Tutarlar tam sayı kuruştur. Artan kuruş katılımcı sırasıyla dağıtılır. Bakiye her seferinde harcamalardan hesaplanır (`src/domain/settle.ts`).

## Bedeli

Cihazda grubun bütün kayıtları bulunmalıdır. İlk açılış bu yüzden büyüktür (10.000 kayıtta 4,9 MB); sonrası yalnız değişen ayları indirir.
