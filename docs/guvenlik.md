# Güvenlik denetimi

Proje içinde yapıldı: 22 Aralık 2026'da OWASP API Security Top 10 (2023) başlıklarıyla, 24 Aralık 2026'da 1.3.1 üzerinde OWASP ASVS başlıklarıyla yeniden. İkincisinde kod okundu ve yerel kopyaya saldırı denemeleri yapıldı: üç hesapla gruplar arası erişim, token ve oturum, deneme yanılma, istek sınırını aşma, sahte bildirim adresi, dosya yükleme, SQL ve CSV enjeksiyonu, taşan ve bozuk gövdeler.

**Sonuç:** kritik ya da yüksek önemde açık bulunmadı. Bulunanlar:

| Önem | Bulgu | Durum |
|---|---|---|
| Orta | Silinen hesaba verilen adres tahmin edilebiliyordu; grup arkadaşı onunla kayıt olup hesabın silinmesini engelleyebilirdi | 1.3.2'de düzeltildi, `Nobody_can_block_an_account_deletion…` |
| Düşük | Metindeki sıfır karakteri PostgreSQL'de 500 hatası veriyordu | 1.3.2'de düzeltildi, `Null_character_is_refused…` |
| Bilgi | Açıklamadaki satır başı karakteri CSV satırını bölebiliyordu | 1.3.2'de düzeltildi, aynı test |
| Bilgi | `/health/metrics` herkese açık | Bilerek: kişisel veri içermez |

Aşağıdaki tabloda "Test" sütunundakiler her gönderimde koşar.

| Başlık | Önlem | Test |
|---|---|---|
| API1 Nesne yetkisi (IDOR) | Harcama ve kişi kimliği hep grup kimliğiyle birlikte aranır | Başka grubun kimliği kendi grubundan denenir |
| API2 Kimlik doğrulama | İptal edilebilir oturum, HttpOnly çerez, artan bekleme | Çıkıştan sonra token, deneme yanılma, şifre değişimi |
| API3 Alan yetkisi | Gövdeler ayrı kayıt tipleri; fazladan alan yok sayılır | Kimlik, sürüm, itiraz ve hesap bağı gövdeye eklenir, hiçbiri işlenmez |
| API4 Kaynak tüketimi | IP ve kullanıcı sınırları, gövde ve fiş alanı üst sınırı | Sınır testleri |
| API5 İşlev yetkisi | Üyelik filtresi grup yolunun tamamında | Uç nokta listesi uygulamadan okunur: hepsi oturumsuz 401, yabancıya 403 |
| API6 İş akışı kötüye kullanımı | Aynı ödeme kilit altında iki kez yazılmaz | Eşzamanlı ödeme testi |
| API7 SSRF | Bildirim adresi yalnız bilinen dört sağlayıcı olabilir | İzin listesi testi |
| API8 Yanlış ayar | CSP, HSTS, nosniff, DENY; yayında CORS kapalı | Başlık testi |
| API9 Envanter | `docs/api.md` | Belgede olmayan uç nokta testi düşürür |
| API10 Dış servisler | Brevo ve bildirim cevapları veri olarak kullanılmaz | |

SQL enjeksiyonu: sorgular EF Core ile parametrelidir; test, SQL metnini ad olarak kaydedip aynen geri okur.

Günlük: şifre, token, e-posta, adres ve davet kodu yazılmaz. Veritabanındaki hata kaydına ve uygulamadan gelen hatalara yazılmadan önce metinden e-posta, token, bağlantı parametresi ve veritabanı değerleri silinir (`Observability.Scrub`). Sunucunun kendi günlüğüne (Render) hatanın ham hâli yazılır; onu yalnız proje sahibi görür. Yavaş istek satırında adresin kalıbı vardır, kendisi yoktur.

Gizli anahtarlar yalnız Render ortam değişkenlerinde ve yerelde `user-secrets` / `.env.local` içindedir; ikisi de depoya girmez.

Ürünün öteki sınırları: [sinirlamalar.md](sinirlamalar.md).

## Bilinen ve kabul edilenler

- `npm audit` derleme araçlarında (Expo CLI içindeki `plist` ve `minimatch`) hizmet engelleme türünden bildirimler gösterir. `react-native-svg` de `css-select`, `css-what` ve `domutils` için bildirim getirir: bunlar CSS'li SVG metni okumak içindir, uygulama kullanmaz. Hiçbiri siteye giden pakette yoktur; önerilen "düzeltme" Expo'yu 52'ye düşürür. CI kritik bildirimde kırmızı olur.
- NuGet taramasında açık yoktur; CI yüksek ve kritik bildirimde kırmızı olur.
- Doğrulanmamış e-postayla da uygulama kullanılır, yalnız uyarı görünür. Başkasının adresiyle kayıt olan biri o kişinin gruplarına erişemez; adresin sahibi şifre sıfırlayarak hesabı alır.
- `/health/metrics` herkese açıktır; yalnız toplam sayı ve süre verir.

## Önlemlerin ayrıntısı

- **Şifre:** ASP.NET `PasswordHasher` (PBKDF2, tuzlu). 8–128 karakter; yaygın şifreler, e-postanın kendisi ve çok az farklı karakterli şifreler reddedilir.
- **Deneme yanılma:** giriş ve kayıt IP başına dakikada 10, davet koduyla katılma kullanıcı başına dakikada 10 istek. Hatalı şifre hesabı değil, denemeyi yapan bağlantıyı bekletir (`LoginGuard.cs`): aynı hesaba aynı IP'den 5 hatadan sonra 1, 2, 4… en çok 15 dakika. E-postayı bilen biri hesabın sahibini dışarıda bırakamaz. Çok sayıda IP'den toplam 20 hata olursa hesap da bekletilir, ama sahibinin daha önce girdiği bağlantılar etkilenmez; şifre sıfırlamak beklemeyi kaldırır. Her hatalı giriş günlüğe yazılır, IP'nin kendisi değil anahtarlı özeti saklanır. Kayıtlı olmayan e-postada da şifre hash'i hesaplanır, yanıt süresinden hesabın varlığı anlaşılmaz.
- **JWT:** HS256, imza anahtarı user-secrets'ta veya ortam değişkeninde (`Jwt__Key`, en az 32 bayt). Issuer, audience, süre (7 gün) ve algoritma doğrulanır.
- **Oturumlar:** her giriş `Sessions` tablosunda bir satırdır, token onun kimliğini (`sid`) taşır ve her istekte kontrol edilir. Çıkış satırı siler: kopyalanmış token işe yaramaz. `GET /me/sessions` açık cihazları listeler, `DELETE /me/sessions/{id}` birini, `DELETE /me/sessions` diğerlerinin hepsini kapatır.
- **Çift ödeme:** aynı ödemenin iki kez yazılmasını engelleyen kontrol, veritabanı kilidi altında yapılır (`pg_advisory_xact_lock`); birden çok sunucu çalışsa da geçerlidir.
- **Toplu oturum iptali:** `TokensValidAfter`; şifre değişince ve hesap silinince bu andan önce verilmiş token'lar her istekte reddedilir.
- **Web oturumu:** token yalnız `oh_token` çerezindedir (HttpOnly, SameSite=Strict, Path=/api, yayında Secure); tarayıcıdan gelen istekte (`Origin` başlığı varsa) cevap gövdesine yazılmaz. Telefon uygulaması onu gövdede alır ve cihazın güvenli deposunda saklar. XSS token'ı çalamaz, başka site çerezle istek atamaz. Çıkışta sunucu çerezi siler (`POST /auth/logout`).
- **Yetki:** `/groups/{id}` altındaki her uç nokta üyeliği kontrol eder (403). Kişi ve harcama kimliklerinin o gruba ait olduğu ayrıca kontrol edilir.
- **Fiş:** yalnız JPEG/PNG/WEBP/HEIC, en fazla 5 MB. Hem bildirilen tür listede olmalı hem dosyanın içeriği gerçekten bu türlerden biri olmalı; saklanan tür içerikten belirlenir. HEIC'te dosyanın markasına bakılır: aynı kabı kullanan MP4, MOV ve AVIF reddedilir. Resmin iskeleti de denetlenir: JPEG'de çerçeve, PNG'de başlık ve bitiş, WEBP'te parça, HEIC'te resim verisi yoksa ya da resim 64 megapikselden büyükse dosya reddedilir (`ImageFormat.cs`). İstek gövdesi 6 MB ile sınırlı. Toplam fiş alanı grup başına 50 MB, demo grubunda 5 MB, bütün uygulamada 250 MB (`Receipts__GroupBytes`, `Receipts__DemoBytes`, `Receipts__TotalBytes`).
- **Anlık haber (`/live`):** oturum ister, veri taşımaz. Her haberde alıcının o anda üye ve oturumunun açık olduğuna veritabanından bakılır; hesap başına en çok 10 bağlantı ([ADR 0008](adr/0008-anlik-haber.md)).
- **Aynı anda yazma:** gruptaki değişiklikler veritabanı kilidiyle sıraya girer; aynı kimlikli iki kayıttan biri yazılır.
- **Yazma sınırı:** kullanıcı başına dakikada 60, günde 1000 yazma isteği (`RateLimit__WritesPerMinute`, `RateLimit__WritesPerDay`); okuma sınırsız. Günlük sayı `DailyWrites` tablosundadır (UTC günü). Reddedilen istekler de sayılır; sunucuyu yeniden başlatmak ya da grubu silmek sayıyı sıfırlamaz.
- **Başlıklar:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. Geliştirme dışında HSTS ve https yönlendirmesi açık.
- **CORS:** yayında kapalıdır: site ile API aynı adrestedir. Başka bir site gerekirse `Cors:Origins` ile verilir. Geliştirmede açıktır.
- **Veritabanı:** geliştirmede SQLite, yayında PostgreSQL (şifreli bağlantı zorunlu). Şema EF Core migrations ile açılışta uygulanır.
- **Ters proxy:** Docker imajında `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`; önünde birden çok proxy olan barındırıcıda gerçek IP'yi taşıyan başlık `RateLimit__IpHeader` ile verilir (Render: `CF-Connecting-IP`). Başlığı dışarıdan gelen istekte silmeyen bir barındırıcıda bu ayarı kullanmayın.
