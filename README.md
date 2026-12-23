# Ortak Hesap

Ev arkadaşları ve arkadaş grupları için ortak gider bölüşme uygulaması. Harcamaları girin; uygulama kimin ne ödediğini, payına ne düştüğünü ve kimin kime ne kadar ödemesi gerektiğini gösterir. Android ve iOS (Expo / React Native, TypeScript).

**▶ Hemen deneyin: [ortak-hesap.onrender.com](https://ortak-hesap.onrender.com)** · "Demo olarak dene"ye basın, kayıt gerekmez.

<p align="center">
  <a href="https://ortak-hesap.onrender.com"><img src="docs/tanitim.gif" width="300" alt="Demo: kimin kime borçlu olduğu, harcama ekleme ve aylık istatistik"></a>
</p>

| Ana ekran | İstatistik | İngilizce |
|---|---|---|
| <img src="docs/ekran-ana.png" width="240" alt="Grup özeti, bütçe ve hesaplaşma"> | <img src="docs/ekran-istatistik.png" width="240" alt="Aylık istatistik ve önceki ayla karşılaştırma"> | <img src="docs/ekran-ingilizce.png" width="240" alt="Uygulamanın İngilizce hâli"> |

**Belgeler:** [mimari](#mimari) · [veritabanı diyagramı](docs/mimari.md#veritabanı) · [API](docs/api.md) · [güvenlik denetimi](docs/guvenlik.md) · [performans ölçümü](docs/performans.md) · [işletim ve geri dönüş](docs/isletim.md) · [teknik kararlar](docs/adr/README.md) · [yol haritası durumu](docs/yol-haritasi.md) · [abonelik](#abonelik-ve-servisler) · [lisans](#lisans)

## Özellikler

- Kişi ekleme (grupta en çok 50); harcamada geçen kişi silinemez. Kişinin gruptaki adı kişi ekranından düzeltilir; aynı adla katılan "Mehmet (2)" olur.
- Harcama: açıklama, tutar, ödeyen, ödeme yöntemi (Kart / Nakit / Havale), kimler arasında eşit bölüneceği, fiş fotoğrafı (kamera veya galeri).
- **Grup özeti:** her kişi için ödedi / payı / bakiye.
- **Kişi detayı:** bakiyenin harcama harcama dökümü.
- **Harcama detayı:** kim ne kadar pay aldı, dahil olmayanlar, fiş.
- **Hesaplaşma:** az sayıda transferle kim kime ne ödeyecek; "Ödendi" ile kapatılır.
- **Hesap ve gruplar (Faz 2a):** e-posta + şifreyle giriş, birden çok grup, davet koduyla katılma. Veriler kendi API'mizde (`api/`) durur; uygulama internet ister.
- **Değişiklik geçmişi:** grupta kim neyi ne zaman ekledi veya sildi (grup, üye, kişi, harcama, ödeme, davet kodu). Silinen kaydın adı ve tutarı geçmişte kalır. Ana ekrandan "Değişiklik geçmişi".
- **İnternetsiz çalışma:** son alınan grup verisi cihazda saklanır, internet yokken uygulama onunla açılır ve "📴 İnternet yok" der. İnternetsiz eklenen harcama ve ödeme cihazda kuyruğa girer, listede "⏳ gönderilmedi" görünür; bağlantı gelince sırayla gönderilir. Kimlik ve saat cihazda üretilir, sunucu aynı kaydı iki kez açmaz. İnternetsiz düzenleme ve silme de kuyruğa girer: liste hemen güncel hâli gösterir, bağlantı gelince sırayla gönderilir. Silinmiş bir kaydın silmesi sorun sayılmaz. İtiraz bağlantı ister. Çıkışta grup verisi cihazdan silinir; kuyruk kullanıcıya bağlıdır, aynı cihazda başka biri girerse öncekinin kayıtları onun adına gönderilmez.
- **Grup ayarları:** ana ekranın altında grup adını değiştirme, dışa aktarma (Excel'de açılan CSV; web'de dosya iner, telefonda paylaşılır) ve gruptan ayrılma. Ayrılan kişinin harcamaları defterde kalır; davet koduyla dönerse eski kişisine bağlanır. Son üye ayrılırken uyarılır ve grup kalıcı olarak silinir.
- **Şifremi unuttum:** giriş ekranından e-posta yazılır, 30 dakika geçerli sıfırlama bağlantısı gider (`/reset?token=…`). Bağlantı tek kullanımlıktır, yeni şifre konunca açık oturumlar kapanır. E-postanın kayıtlı olup olmadığı yanıttan anlaşılmaz. Geliştirmede e-posta gönderilmez, bağlantı API çıktısına yazılır.
- **Hesap güvenliği:** gruplar ekranında "Şifreyi değiştir" (mevcut şifre ister, diğer cihazlardaki oturumları kapatır) ve "Hesabı sil" (şifre ve onay ister; e-posta ve istenirse gruplardaki ad silinir, harcamalar diğer üyeler için kalır; başka üyesi olmayan grup bütünüyle silinir). "Açık cihazlar" listesinden istenen cihazın oturumu uzaktan kapatılır.
- **Ortak cihaz:** web'de girişte "Bu ortak bir cihaz" seçilirse grup verisi yalnız sekmede durur, oturum tarayıcı kapanınca (en geç 12 saatte) biter. Normal cihazda da 7 gün kullanılmazsa yerel grup verisi silinir.
- **Arama ve paylaşma:** ana ekranda harcama ya da kişi adıyla arama; hesaplaşma listesi "Paylaş" ile WhatsApp'a ya da telefonun paylaşım penceresine gider.
- **Tutarla bölme:** harcama eklerken "Eşit" ya da "Tutarla" seçilir; tutarla bölmede her kişinin payı girilir, toplam tutmadan kaydedilmez.
- **Düzenleme:** harcama detayında "✏️ Düzenle" ile ad, tutar, ödeyen, yöntem, kategori ve kişiler değiştirilir; tarih ve fiş korunur, eski ad ve tutar geçmişe yazılır.
- **Bütçe ve limit:** gruba aylık bütçe, kişiye aylık pay limiti konur; %80'de uyarır, aşılınca kırmızı olur. Harcamayı engellemez.
- **Aylık rapor:** istatistik ekranı kategorileri önceki dönemle karşılaştırır; "Aylık rapor" yazdırma penceresini açar, oradan PDF kaydedilir.
- **Bildirim (web):** açılırsa gruba harcama eklenince ya da itiraz edilince tarayıcı bildirimi gelir. İçi boştur; tutar ve ad bildirim sunucularından geçmez.
- **Dil:** Türkçe ve İngilizce (giriş ve Gruplar ekranında). Gizlilik metni ve bazı sunucu mesajları yalnız Türkçedir.
- **İtiraz:** bir üye harcama detayından "İtiraz et" ile nedenini yazar; harcamada ve listede "⚠️ itiraz var" görünür. Herhangi bir üye itirazı kaldırabilir; iki işlem de geçmişe yazılır.

## Çalıştırma

Önce API, sonra uygulama çalışmalı.

### API (bilgisayarda)

.NET 10 SDK gerekir. İlk seferde JWT imza anahtarını user-secrets'a yazın (kodda ve repoda yok):

```powershell
cd api/OrtakHesap.Api
dotnet user-secrets set "Jwt:Key" ([Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48)))
```

Sonra:

```powershell
cd api/OrtakHesap.Api
dotnet run
```

API `http://localhost:5200` adresinde açılır (aynı ağdaki telefonlar için `0.0.0.0:5200`). Veritabanı `api/OrtakHesap.Api/ortakhesap.db` (SQLite), ilk açılışta EF migrations ile kurulur; sonraki şema değişiklikleri de açılışta uygulanır. Şema değişince: `dotnet ef migrations add <Ad>`. Windows Güvenlik Duvarı izin sorarsa telefondan erişim için özel ağa izin verin.

Web sürümü API'ye kendi adresinin `/api` yolundan ulaşır: geliştirmede Expo sunucusu (`metro.config.js`) bu istekleri `localhost:5200`'e aktarır. Bu yüzden telefon tarayıcısı için ek ayar gerekmez; yalnız web adresini açın.

Telefona kurulan uygulama (Expo Go) için proje kökünde `.env.local` dosyası açıp bilgisayarın yerel IP'sini yazın, sonra `npx expo start`'ı yeniden başlatın:

```
EXPO_PUBLIC_API_URL=http://192.168.1.x:5200
```

### Demo girişi

Giriş ekranında **"Demo olarak dene"** düğmesi var: kayıt olmadan, örnek harcamaları olan "Demo Ev" grubuyla uygulamayı açar. Her tıklama ziyaretçiye özel yeni bir hesap açar, kimse başkasının demosunu görmez; 24 saati geçen demolar silinir (`Demo.cs`). `Demo:Enabled` ile açılıp kapanır. Demo hesabıyla davet koduyla gruba katılınamaz.

### Uygulama

```powershell
npm install
npx expo start
```

Tarayıcıda `http://localhost:8081` açılır. Android için emülatör açıkken `a` tuşuna basın ya da APK derleyin (aşağıda, "Telefon uygulaması").

### Web (tarayıcıda)

`npx expo start` çalışırken bilgisayarda `http://localhost:8081` adresinden açılır. Aynı Wi-Fi'daki bir telefonda bilgisayarın yerel IP adresiyle açılır (ör. `http://192.168.1.x:8081`). Web sürümünde giriş token'ı httpOnly çerezde, telefonda `expo-secure-store`'da durur.

iPhone'da tarayıcıdan kamera (fiş çekme) yalnız `https` ile açılır; `http://192.168...` adresinde siyah ekran gelir. Geçici bir https linki için:

```powershell
npx expo start --web --tunnel ngrok
```

Çıkan `https://...exp.direct` adresini telefonda açın. API de aynı adresin `/api` yolundan gelir, ayrıca https gerekmez. `.env.local` içinde `EXPO_PUBLIC_API_URL` varsa silin; yoksa web o adrese gider ve https sayfa http API'ye istek atamaz.

Link, komut çalıştığı sürece açıktır ve linki bilen herkes uygulamanın giriş sayfasına ulaşabilir; işiniz bitince kapatın.

## Test

```powershell
npm test          # hesap mantığı (node:test); kapsam: npm run test:coverage
npm run typecheck # TypeScript
npm run e2e       # tarayıcı testleri (Playwright; çalışan API + web gerekir)
cd api; dotnet test # API entegrasyon testleri (xUnit + WebApplicationFactory)
```

## Mimari

<img src="docs/mimari-3b.png" alt="Mimarinin 3B ağacı: cihaz, sunucu, veritabanı, dış servisler ve otomasyon dalları">

Web sitesi ve Android uygulaması aynı koddan çıkar. Site ve API tek Docker servisidir, kalıcı veri PostgreSQL'dedir.

```mermaid
flowchart LR
  subgraph Cihaz
    UI["Ekranlar<br/>app/"] --> DATA["Veri katmanı<br/>src/api.ts, useData.ts"]
    UI --> DOMAIN["Hesap mantığı<br/>src/domain"]
    DATA <--> CACHE[("Yerel kopya ve<br/>gönderilmemiş kayıtlar")]
  end
  subgraph Render["Render: tek Docker servisi"]
    WEB["Web dosyaları<br/>wwwroot"]
    API["ASP.NET Core API<br/>/api"]
  end
  DATA -- "HTTPS / JSON" --> API
  UI -. "ilk açılış" .-> WEB
  API --> DB[("PostgreSQL<br/>Neon")]
  API -. "şifre sıfırlama" .-> MAIL["Brevo"]
  API -. "içi boş bildirim" .-> PUSH["Tarayıcı bildirim<br/>sunucuları"]
  GH["GitHub Actions"] -- "testler yeşilse yayın" --> Render
  GH -. "3 saatte bir yoklama" .-> API
  PC["Günlük yedek görevi"] --> DB
  PC -- "şifreli dosya" --> OD["OneDrive"]
```

| Klasör | İş |
|---|---|
| `app/` | Ekranlar (expo-router: her dosya bir ekran) |
| `src/domain/` | Hesap mantığı: bölüşüm, bakiye, hesaplaşma, istatistik, internetsiz kuyruk. Ekrandan ve veritabanından bağımsız |
| `src/` | API istemcisi, veri yenileme, ortak bileşenler |
| `api/OrtakHesap.Api/` | ASP.NET Core API, EF Core (geliştirmede SQLite, yayında PostgreSQL) |
| `api/OrtakHesap.Api.Tests/` | API testleri |
| `e2e/` | Tarayıcı testleri |

Veritabanı şeması ve internetsiz kayıt akışı: [docs/mimari.md](docs/mimari.md). Döndürülebilir 3B sürüm: [docs/mimari-3b.html](docs/mimari-3b.html) (GitHub çalıştırmaz, indirip tarayıcıda açın).

Tasarım kararları:

- **Tutarlar kuruş cinsinden tam sayı.** Ondalık hata olmaz. 100 ₺ üç kişiye 33,34 + 33,33 + 33,33 olarak bölünür; artan kuruş kişi listesindeki sırayla dağıtılır.
- **Bakiye saklanmaz, her seferinde harcamalardan hesaplanır.** Bu yüzden ekranlar arasında tutarsızlık çıkmaz.
- **"Ödendi" bir ödeme kaydıdır** (`kind = 'settlement'`). Borçlu ödeyen, alacaklı tek katılımcı olur; bakiyeyi kapatır ama "ödedi / payı" toplamlarını şişirmez.
- **Hesaplaşma açgözlü eşleştirmeyle yapılır:** en çok borçlu en çok alacaklıya öder, en fazla n−1 transfer çıkar. Her zaman en az transfer sayısını garanti etmez, ama küçük gruplarda pratikte yeterlidir.
- **Yetki sunucuda:** `/groups/{id}` altındaki her uç nokta kullanıcının o grubun üyesi olduğunu kontrol eder, değilse 403. Ödeyen ve katılımcıların aynı grubun kişileri olduğu da sunucuda doğrulanır.
- **Kişi ≠ kullanıcı:** grupta kayıtlı olmayan arkadaşlar isim olarak eklenebilir; gruba katılan kullanıcı için kendiliğinden bir kişi açılır. Grup üyesinin kişisi ve harcamada geçen kişi silinemez.
- **Davet kodu** 10 haneli, rastgele (`RandomNumberGenerator`, ~50 bit), 7 gün geçerli. "Kodu yenile" eskisini hemen iptal eder.
- **Harcamalar ay ay eşitlenir:** `GET /groups/{id}?byMonth=true` harcamaları değil her ayın kayıt sayısını ve içerik özetini verir; uygulama yalnız özeti değişen ayları `GET /groups/{id}/expenses?months=…` ile ister. Uzun geçmiş her değişiklikte baştan inmez, ama cihazda kayıtların hepsi bulunur: bakiye, istatistik, arama ve internetsiz kullanım eksik kayıtla hesap yapmaz. Ana ekran listeyi 50'şer çizer.
- **Ekranlar 15 saniyede bir tazelenir:** başka üyenin eklediği harcama sayfa yenilenmeden görünür. Anlık güncelleme (realtime) Faz 3'te.

## Güvenlik

- **Şifre:** ASP.NET `PasswordHasher` (PBKDF2, tuzlu). 8–128 karakter; yaygın şifreler, e-postanın kendisi ve çok az farklı karakterli şifreler reddedilir.
- **Deneme yanılma:** giriş ve kayıt IP başına dakikada 10, davet koduyla katılma kullanıcı başına dakikada 10 istek. Hatalı şifre hesabı değil, denemeyi yapan bağlantıyı bekletir (`LoginGuard.cs`): aynı hesaba aynı IP'den 5 hatadan sonra 1, 2, 4… en çok 15 dakika. E-postayı bilen biri hesabın sahibini dışarıda bırakamaz. Çok sayıda IP'den toplam 20 hata olursa hesap da bekletilir, ama sahibinin daha önce girdiği bağlantılar etkilenmez; şifre sıfırlamak beklemeyi kaldırır. Her hatalı giriş günlüğe yazılır, IP'nin kendisi değil anahtarlı özeti saklanır. Kayıtlı olmayan e-postada da şifre hash'i hesaplanır, yanıt süresinden hesabın varlığı anlaşılmaz.
- **JWT:** HS256, imza anahtarı user-secrets'ta veya ortam değişkeninde (`Jwt__Key`, en az 32 bayt). Issuer, audience, süre (7 gün) ve algoritma doğrulanır.
- **Oturumlar:** her giriş `Sessions` tablosunda bir satırdır, token onun kimliğini (`sid`) taşır ve her istekte kontrol edilir. Çıkış satırı siler: kopyalanmış token işe yaramaz. `GET /me/sessions` açık cihazları listeler, `DELETE /me/sessions/{id}` birini, `DELETE /me/sessions` diğerlerinin hepsini kapatır.
- **Çift ödeme:** aynı ödemenin iki kez yazılmasını engelleyen kontrol, veritabanı kilidi altında yapılır (`pg_advisory_xact_lock`); birden çok sunucu çalışsa da geçerlidir.
- **Toplu oturum iptali:** `TokensValidAfter`; şifre değişince ve hesap silinince bu andan önce verilmiş token'lar her istekte reddedilir.
- **Web oturumu:** token JavaScript'e verilmez; `oh_token` çerezinde (HttpOnly, SameSite=Strict, Path=/api, yayında Secure). XSS token'ı çalamaz, başka site çerezle istek atamaz. Çıkışta sunucu çerezi siler (`POST /auth/logout`).
- **Yetki:** `/groups/{id}` altındaki her uç nokta üyeliği kontrol eder (403). Kişi ve harcama kimliklerinin o gruba ait olduğu ayrıca kontrol edilir.
- **Fiş:** yalnız JPEG/PNG/WEBP/HEIC, en fazla 5 MB; tür dosyanın ilk baytlarından belirlenir. İstek gövdesi 6 MB ile sınırlı. Toplam fiş alanı grup başına 50 MB, demo grubunda 5 MB, bütün uygulamada 250 MB (`Receipts__GroupBytes`, `Receipts__DemoBytes`, `Receipts__TotalBytes`).
- **Yazma sınırı:** kullanıcı başına dakikada 60, günde 1000 yazma isteği (`RateLimit__WritesPerMinute`, `RateLimit__WritesPerDay`); okuma sınırsız. Günlük sayı veritabanından okunur, sunucu yeniden başlayınca sıfırlanmaz.
- **Başlıklar:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. Geliştirme dışında HSTS ve https yönlendirmesi açık.
- **CORS:** yayında kapalıdır: site ile API aynı adrestedir. Başka bir site gerekirse `Cors:Origins` ile verilir. Geliştirmede açıktır.
- **Veritabanı:** geliştirmede SQLite, yayında PostgreSQL (şifreli bağlantı zorunlu). Şema EF Core migrations ile açılışta uygulanır.
- **Ters proxy:** Docker imajında `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`; önünde birden çok proxy olan barındırıcıda gerçek IP'yi taşıyan başlık `RateLimit__IpHeader` ile verilir (Render: `CF-Connecting-IP`). Başlığı dışarıdan gelen istekte silmeyen bir barındırıcıda bu ayarı kullanmayın.

Yapılacaklar: e-posta doğrulama.

## Yayına alma

Uygulama tek bir Docker servisi olarak çalışır: web uygulaması kök adreste, API `/api` altında, aynı adreste (CORS gerekmez). Kökteki `Dockerfile` web paketini (`npx expo export -p web`) ve API'yi derler; Docker'ı destekleyen her barındırma servisinde çalışır.

Sağlık denetimi: `GET /api/health` sunucu açıksa 200 döner, veritabanına bakmaz (sürekli sorulduğu için Neon hiç uyumazdı); veritabanı yoksa sunucu zaten açılmaz. Render ücretsiz planda 15 dakika boş kalan sunucuyu uyutur: `KeepAwake.cs` 10 dakikada bir bu adrese istek atarak uyanık tutar. `render.yaml` bunu `healthCheckPath` olarak kullanır. Yanıttaki `version` yayındaki commit'tir.

Ortam değişkenleri:

| Değişken | Değer |
|---|---|
| `ConnectionStrings__Postgres` | PostgreSQL bağlantısı. `postgresql://kullanıcı:şifre@host/db?sslmode=require` biçimi de olur. Yayında zorunlu; yoksa API açılmaz. Bağlantı her zaman şifreli (`SslMode=Require` ve üstü). |
| `Jwt__Key` | En az 32 baytlık rastgele anahtar (`openssl rand -base64 48`). Değişirse herkes yeniden giriş yapar. |
| `Cors__Origins__0` | İsteğe bağlı: API'yi başka bir adresten çağıracak web sitesi. Tek serviste gerekmez. |
| `Email__BrevoApiKey` | Şifre sıfırlama e-postaları için [Brevo](https://www.brevo.com) API anahtarı. Yoksa "Şifremi unuttum" hata verir, geri kalan her şey çalışır. |
| `Email__From` | Gönderen e-posta adresi; Brevo'da doğrulanmış olmalı. Kendi alan adı gerekmez (Gmail adresi olursa Brevo, gönderen adresini kendi alan adıyla değiştirir). |
| `App__Url` | Sıfırlama bağlantısının başındaki site adresi. Render'da verilmez (`RENDER_EXTERNAL_URL` kullanılır). |
| `Demo__Enabled` | `true` ise "Demo olarak dene" çalışır (`render.yaml`de açık). |

### Yedek

Neon'un ücretsiz planı yalnız son 6 saate dönebilir; daha eskisi için yedek alın (önce bir kez `npx neon@9.22.2 auth`):

```powershell
powershell -ExecutionPolicy Bypass -File api/araclar/yedek.ps1
```

Dosya `%USERPROFILE%\OrtakHesap-yedek` klasörüne yazılır, en yeni 30 yedek tutulur. Yedek alınamazsa Windows bildirimi çıkar ve klasörde `YEDEK-ALINAMADI.txt` oluşur. Yedek alıp geri yükleme her gönderimde CI'da denenir. Aynı görev Neon'da günlük bir kopya dalı (`yedek-YYYYAAGG`, en yeni 3'ü) açar: bilgisayar bozulursa Neon panelinden bu dala dönülür. Üçüncü kopya OneDrive'daki `OrtakHesap-yedek` klasörüne gider: aynı şifreli dosyalar, en yeni 30'u durur. OneDrive kapalıysa yedek alınamadı sayılır.

Site ya da veritabanı çalışmazsa `.github/workflows/nabiz.yml` (3 saatte bir) başarısız olur ve GitHub depo sahibine e-posta atar. Aynı iş günde bir, son yedek 3 günden eskiyse de uyarır (`/api/health/backup`). Uyarının geldiğini denemek için: Actions > Nabız > Run workflow > Sahte arıza. Bunu yeni sürüm yayına çıktıktan sonra yapın: Render kırmızı işi olan sürümü yayına almaz. 

Yedeklerin içinde kullanıcı verisi vardır; dosyalar AES-256-GCM ile şifrelidir (`.zip.sifreli`), şifresiz hâli diske yazılmaz. Anahtar ilk yedekte üretilir, yedeklerden ayrı durur (`%USERPROFILE%\.ortakhesap\yedek-anahtar.txt`) ve yalnız o Windows hesabıyla açılır. **Anahtarı bir kez gösterip şifre yöneticinize kaydedin**, yoksa bilgisayar bozulunca ya da Windows yeniden kurulunca OneDrive'daki dosyalar da açılamaz (Neon'daki kopyalar anahtar istemez):

```powershell
powershell -ExecutionPolicy Bypass -File api/araclar/yedek.ps1 -AnahtariGoster
```

Geri yükleme yalnız boş bir veritabanına yapılır: Neon'da yeni bir veritabanı açın, API'yi `ConnectionStrings__Postgres` ona bakarken bir kez çalıştırın (şemayı kurar), sonra `DB_URL` aynı adresken `api/araclar/yedek.ps1 -Yukle <dosya.zip.sifreli>`. Başka bilgisayarda: `YEDEK_ANAHTAR` ortam değişkenine kaydettiğiniz anahtarı verip `dotnet run api/araclar/yedek.cs -- yukle <dosya>`.

### Telefon uygulaması (EAS)

`eas.json` iki profil içerir; ikisi de yayındaki API'ye (`https://ortak-hesap.onrender.com/api`) bağlanır. Render adresi farklı çıkarsa `eas.json`daki `EXPO_PUBLIC_API_URL`'yi düzeltin. Paket kimliği `app.ortakhesap` (`app.json`); mağazaya ilk yüklemeden sonra değiştirilemez.

```powershell
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```

`preview` doğrudan telefona kurulan bir APK verir. Mağaza için `--profile production`, ardından `npx eas-cli@latest submit` (Google Play ve Apple geliştirici hesabı gerekir).

Şema açılışta kendiliğinden kurulur ve güncellenir. Telefon uygulaması yayındaki API'ye `EXPO_PUBLIC_API_URL=https://<adres>/api` ile bağlanır.

Veritabanı şeması iki ayrı migration dizisiyle tutulur: geliştirme (SQLite) `Migrations/`, yayın (PostgreSQL) `Migrations/Postgres/`. Model değişince ikisi de üretilir (`api/OrtakHesap.Api` içinde, API kapalıyken):

```powershell
dotnet ef migrations add <Ad> --context AppDb
dotnet ef migrations add <Ad> --context PgDb --output-dir Migrations/Postgres
```

## Yol haritası

- E-posta doğrulama.
- Android uygulamasına bildirim (Firebase hesabı gerekir) ve Play Store yayını.
- Fiş okuma (OCR) ve karanlık tema.

## Abonelik ve servisler

Uygulama ücretsizdir: ücretli abonelik, reklam ya da uygulama içi satın alma yoktur. Yayındaki sürüm şu servislerin ücretsiz planlarıyla çalışır:

| Servis | İş | Plan | Bilinmesi gereken |
|---|---|---|---|
| [Render](https://render.com) | Site ve API | Ücretsiz | 15 dakika boş kalınca uyur; `KeepAwake.cs` uyanık tutar |
| [Neon](https://neon.tech) | PostgreSQL | Ücretsiz | Yalnız son 6 saate dönülebilir; günlük yedek bu yüzden var |
| [Brevo](https://www.brevo.com) | Şifre sıfırlama e-postası | Ücretsiz | İsteğe bağlı; anahtar verilmezse yalnız bu özellik çalışmaz |
| [GitHub Actions](https://github.com/features/actions) | Testler ve izleme | Ücretsiz kota | Testler yeşil değilse yayın olmaz |

Kendi kopyanızı kurarken bu hesapları siz açarsınız; planların güncel sınırları servislerin kendi sayfalarındadır.

## Lisans

[MIT](LICENSE) © 2026 Mehmet Emre Dereli. Kodu kullanabilir, değiştirebilir ve dağıtabilirsiniz; telif ve lisans metni korunmalıdır. Proje Expo'nun MIT lisanslı başlangıç şablonundan başladı, onun telif satırı da lisans dosyasındadır.
