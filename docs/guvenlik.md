# Güvenlik denetimi

22 Aralık 2026'da OWASP API Security Top 10 (2023) başlıklarına göre kodun sahibi tarafında yapıldı; bağımsız bir sızma testi değildir. "Test" sütunundakiler her gönderimde koşar.

| Başlık | Önlem | Test |
|---|---|---|
| API1 Nesne yetkisi (IDOR) | Harcama ve kişi kimliği hep grup kimliğiyle birlikte aranır | Başka grubun kimliği kendi grubundan denenir |
| API2 Kimlik doğrulama | İptal edilebilir oturum, HttpOnly çerez, artan bekleme | Çıkıştan sonra token, deneme yanılma, şifre değişimi |
| API3 Alan yetkisi | Gövdeler ayrı kayıt tipleri; fazladan alan yok sayılır | |
| API4 Kaynak tüketimi | IP ve kullanıcı sınırları, gövde ve fiş alanı üst sınırı | Sınır testleri |
| API5 İşlev yetkisi | Üyelik filtresi grup yolunun tamamında | Uç nokta listesi uygulamadan okunur: hepsi oturumsuz 401, yabancıya 403 |
| API6 İş akışı kötüye kullanımı | Aynı ödeme kilit altında iki kez yazılmaz | Eşzamanlı ödeme testi |
| API7 SSRF | Bildirim adresi yalnız bilinen dört sağlayıcı olabilir | İzin listesi testi |
| API8 Yanlış ayar | CSP, HSTS, nosniff, DENY; yayında CORS kapalı | Başlık testi |
| API9 Envanter | `docs/api.md` | Belgede olmayan uç nokta testi düşürür |
| API10 Dış servisler | Brevo ve bildirim cevapları veri olarak kullanılmaz | |

SQL enjeksiyonu: sorgular EF Core ile parametrelidir; test, SQL metnini ad olarak kaydedip aynen geri okur.

Günlük: şifre, token, e-posta, adres ve davet kodu yazılmaz. Yavaş istek satırında adresin kalıbı vardır, kendisi yoktur.

Gizli anahtarlar yalnız Render ortam değişkenlerinde ve yerelde `user-secrets` / `.env.local` içindedir; ikisi de depoya girmez.

## Bilinen ve kabul edilenler

- `npm audit` derleme araçlarında (Expo CLI içindeki `plist` ve `minimatch`) hizmet engelleme türünden bildirimler gösterir. Bu kod kullanıcıya giden pakette yoktur; önerilen "düzeltme" Expo'yu 52'ye düşürür. CI kritik bildirimde kırmızı olur.
- NuGet taramasında açık yoktur; CI yüksek ve kritik bildirimde kırmızı olur.
- E-posta doğrulaması yoktur: biri başkasının adresiyle kayıt olabilir, ama o adresin gruplarına erişemez.
- `/health/metrics` herkese açıktır; yalnız toplam sayı ve süre verir.
