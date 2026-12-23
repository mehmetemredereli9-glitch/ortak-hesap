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
- **Sayılar:** `/api/health/metrics`. Yeniden başlayınca sıfırlanır.
- **Uyarı:** `nabiz.yml` 3 saatte bir siteye, veritabanına ve son hatalara, günde bir yedeğe ve e-postaların ulaşıp ulaşmadığına (`/api/health/mail`) bakar; sorun varsa GitHub e-posta atar.

## Yeni sürüm bozuksa

1. Render panelinde servisin **Events** sayfasından çalışan son sürüm için **Rollback** seçin. Render bundan sonra otomatik yayını kapatır.
2. Kodda geri alın: `git revert <commit>` ve gönderin. Testler yeşilse yayına çıkar.
3. Render'da otomatik yayını yeniden açın.

Yayın takılırsa: Render bütün GitHub işlerine bakar. Son 3 saatte sunucu hatası olduysa `Nabız` kırmızıdır ve düzeltmeyi de bekletebilir; yeni bir paket açığı CI'ı durdurabilir. İkisinde de Render panelinden **Manual Deploy** ile yayınlayın.

Veritabanı geri alınmaz ve gerekmez: şema değişiklikleri yalnız ekler, önceki sürüm yeni sütunları görmezden gelir. Prova (23 Aralık 2026, yerel PostgreSQL): `313fb7d` yeni sürümün veritabanıyla açıldı, giriş, ekleme ve düzenleme çalıştı; yeniden yeni sürüme geçince kayıtlar ve bütçe duruyordu. Sütun silmek ya da adını değiştirmek gerekirse iki ayrı sürüme bölün.

## Veri bozulduysa

1. Son 6 saat içindeyse Neon panelinden o ana dönün.
2. Daha eskiyse Neon'daki `yedek-YYYYAAGG` dalına geçin.
3. Neon erişilemiyorsa şifreli dosyayı boş bir veritabanına yükleyin ([yayin.md](yayin.md), "Yedek"). Yedek anahtarı şifre yöneticinizde olmalı.

Geri yükleme her gönderimde CI'da gerçek dosyayla denenir.
