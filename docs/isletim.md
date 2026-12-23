# İşletim ve geri dönüş

## Ortamlar

| | Geliştirme | Yayın |
|---|---|---|
| Veritabanı | SQLite dosyası | PostgreSQL (yoksa sunucu açılmaz) |
| İmza anahtarı | `user-secrets` | `Jwt__Key` ortam değişkeni |
| CORS | Açık | Kapalı |
| Çerez | http'de de çalışır | Yalnız https |
| Günlük | Düz yazı | JSON |
| E-posta | Konsola yazılır | Brevo |

## İzleme

- **Günlük:** Render paneli, Logs. Kullanıcının söylediği hata kodunu aratın (`Hata kodu ab12cd34`); hemen üstündeki satır hatanın kendisidir. Uygulamada oluşan hatalar `Uygulama hatası` ile başlar.
- **Kalıcı hata kaydı:** Render günlüğü birkaç gün sonra silinir; sunucu ve uygulama hataları veritabanında 30 gün durur. Neon panelinde SQL Editor: `SELECT "At", "Source", "Code", "Message", "Detail" FROM "ErrorLogs" ORDER BY "At" DESC LIMIT 50;` Belirli bir kod için `WHERE "Code" = 'ab12cd34'`. Kaynak başına günde en çok 200 kayıt yazılır; veritabanı çalışmıyorsa hata yalnız Render günlüğündedir.
- **İstek günlüğü:** her istek tek satır JSON'dur: adres kalıbı, durum, süre ve iz kimliği. 1 saniyeyi aşan istek ve 200 ms'yi aşan sorgu uyarı düzeyinde yazılır; sorgu metninde değer yoktur.
- **OpenTelemetry:** `OTEL_EXPORTER_OTLP_ENDPOINT` (ve gerekiyorsa `OTEL_EXPORTER_OTLP_HEADERS`) ortam değişkeni verilince istek ve PostgreSQL izleri o toplayıcıya gider. Yayında tanımlı değildir. Adresin kendisi değil kalıbı gönderilir.
- **Pano:** uygulamada Hesabım, Sistem durumu (`/status`): son 24 saatin p50, p95, istek ve hata sayısı, saat saat; açılıştan beri süre dağılımı, en çok kullanılan uçlar, sorgu süreleri, bellek ve işlemci. Kaynağı `/api/health/metrics`; sunucu belleğindedir, yeniden başlayınca sıfırlanır.
- **Hata payı:** hedef, isteklerin %99,5'inin sunucu hatası almamasıdır (200 istekte 1). Sağlık yoklamaları ve canlı bağlantı sayılmaz, yoksa oran olduğundan iyi görünürdü. Pano kalan payı gösterir. Pay biterse yeni özellik durur, önce hatanın nedeni bulunur.
- **Uyarı:** `nabiz.yml` 3 saatte bir (GitHub yoğunken atlar; 9 saate varan ara görüldü) siteye, veritabanına ve son hatalara, günde bir yedeğe ve e-postaların ulaşıp ulaşmadığına (`/api/health/mail`) bakar; sorun varsa GitHub e-posta atar.

## Arıza kılavuzu

Uyarı gelince sırayla:

1. `/api/health` cevap veriyor mu? Vermiyorsa Render panelinde servis çalışıyor mu bakın; son yayından sonra başladıysa eski sürüme dönün (aşağıda).
2. `/api/health/ready` 200 mü? Değilse sorun veritabanındadır: Neon panelinde projenin durumuna bakın. Sunucuyu yeniden başlatmak gerekmez; veritabanı dönünce bağlantı kendiliğinden kurulur.
3. İkisi de iyiyse Sistem durumu panosunda hangi saatte hata başladığına, sonra `ErrorLogs` tablosuna bakın.
4. Düzelince aynı hatayı yakalayan bir test ekleyin.

| Belirti | Kullanıcı ne görür | Veri |
|---|---|---|
| Veritabanı yok | Sunucu 503 döner; uygulama son veriyi gösterir, yeni kayıt cihazda bekler | Kaybolmaz, kendiliğinden gider |
| Sunucu yok | Uygulama internetsiz gibi çalışır | Aynı |
| Sunucu bir kayda hep 500 döner | 8 denemeden sonra kayıt "Gönderilemeyenler"e düşer | Cihazda durur, kullanıcı yeniden dener |

### Kesinti provası

`api/araclar/kesinti.mjs` sunucuyu açar, veritabanını durdurur, bu sırada kayıt dener (503 beklenir), veritabanını geri açar ve aynı kaydın bir kez yazıldığını denetler; sonra sunucuyu yeniden başlatıp kaydın ve oturumun durduğuna bakar. 23 Aralık 2026'da yerelde geçti, CI'da her gönderimde koşar.

## Yeni sürüm bozuksa

1. Render panelinde servisin **Events** sayfasından çalışan son sürüm için **Rollback** seçin. Render bundan sonra otomatik yayını kapatır.
2. Kodda geri alın: `git revert <commit>` ve gönderin. Testler yeşilse yayına çıkar.
3. Render'da otomatik yayını yeniden açın.

Yayın takılırsa: Render bütün GitHub işlerine bakar. Son 3 saatte sunucu hatası olduysa `Nabız` kırmızıdır ve düzeltmeyi de bekletebilir; yeni bir paket açığı CI'ı durdurabilir. İkisinde de Render panelinden **Manual Deploy** ile yayınlayın.

Veritabanı geri alınmaz ve gerekmez: şema değişiklikleri yalnız ekler, önceki sürüm yeni sütunları görmezden gelir. Prova (23 Aralık 2026, yerel PostgreSQL): `e050fd3` yeni sürümün veritabanıyla açıldı, giriş, ekleme ve düzenleme çalıştı; yeniden yeni sürüme geçince kayıtlar ve bütçe duruyordu. Aynı prova `bde77b1` ile yeni indeksli şema arasında da geçti. Render'daki Rollback düğmesiyle canlı prova yapılmadı. Sütun silmek ya da adını değiştirmek gerekirse iki ayrı sürüme bölün.

## Veri bozulduysa

1. Son 6 saat içindeyse Neon panelinden o ana dönün.
2. Daha eskiyse Neon'daki `yedek-YYYYAAGG` dalına geçin.
3. Neon erişilemiyorsa şifreli dosyayı boş bir veritabanına yükleyin ([yayin.md](yayin.md), "Yedek"). Yedek anahtarı şifre yöneticinizde olmalı.

Geri yükleme her gönderimde CI'da gerçek dosyayla denenir.
