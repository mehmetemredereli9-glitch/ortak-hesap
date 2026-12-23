# 0007: Bildirimin içi boş

**Durum:** kabul edildi

## Sorun

Tarayıcı bildirimi Google, Mozilla, Microsoft ya da Apple sunucularından geçer.

## Karar

Bildirim yükü boştur; ekranda sabit bir metin çıkar. İmza anahtarı `Jwt:Key`den türetilir, ayrı gizli anahtar gerekmez. Yalnız bilinen sağlayıcı adresleri kabul edilir.

## Bedeli

Bildirim ne olduğunu söylemez. `Jwt:Key` değişirse herkes bildirimi yeniden açar. Telefon uygulamasında bildirim yoktur, Firebase hesabı gerekir.
