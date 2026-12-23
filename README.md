# Ortak Hesap

Ev arkadaşları ve arkadaş grupları için ortak gider bölüşme uygulaması. Harcamaları girin; uygulama kimin ne ödediğini, payına ne düştüğünü ve kimin kime ne kadar ödemesi gerektiğini gösterir. Web ve Android (Expo / React Native, TypeScript). iPhone'da site tarayıcıdan kullanılır, proje sahibi kendi telefonunda denedi; ayrı bir iOS uygulaması derlenmedi. Android uygulaması emülatörde denendi, gerçek telefona henüz kurulmadı. Site gerçek bir Android telefonda (Redmi Note 13 Pro, Android 15, Chrome) denendi: giriş, harcama ekleme, internetsiz kayıt ve bağlantı gelince gönderme, grafikler.

**▶ Hemen deneyin: [ortak-hesap.onrender.com](https://ortak-hesap.onrender.com)** · "Demo olarak dene"ye basın, kayıt gerekmez.

<p align="center">
  <a href="https://ortak-hesap.onrender.com"><img src="docs/tanitim.gif" width="300" alt="Demo: kimin kime borçlu olduğu, harcama ekleme ve aylık istatistik"></a>
</p>

Kısa tanıtım videosu (internetsiz kayıt dahil): [docs/tanitim.webm](docs/tanitim.webm)

| Ana ekran | İstatistik | Karanlık tema | İngilizce |
|---|---|---|---|
| <img src="docs/ekran-ana.png" width="240" alt="Grup özeti, bütçe ve hesaplaşma"> | <img src="docs/ekran-istatistik.png" width="240" alt="Aylık istatistik ve önceki ayla karşılaştırma"> | <img src="docs/ekran-karanlik.png" width="240" alt="Ana ekranın karanlık teması"> | <img src="docs/ekran-ingilizce.png" width="240" alt="Uygulamanın İngilizce hâli"> |

**Gerçek telefonda:** Redmi Note 13 Pro, Chrome'da canlı site (23 Aralık 2026): ana ekran, internetsiz kayıt, karanlık temada istatistik ve harcamalar.

<img src="docs/telefon-denemesi.png" width="720" alt="Redmi Note 13 Pro'da ana ekran, internetsiz kayıt uyarısı, istatistik ve harcama geçmişi">

**Belgeler:** [mimari](#mimari) · [veritabanı diyagramı](docs/mimari.md#veritabanı) · [API](docs/api.md) · [güvenlik denetimi](docs/guvenlik.md) · [performans ölçümü](docs/performans.md) · [test raporu](docs/test-raporu.md) · [bilinen sınırlamalar](docs/sinirlamalar.md) · [işletim ve geri dönüş](docs/isletim.md) · [teknik kararlar](docs/adr/README.md) · [mülakat soruları](docs/mulakat.md) · [yol haritası durumu](docs/yol-haritasi.md) · [abonelik](#abonelik-ve-servisler) · [lisans](#lisans)

## Özellikler

- Harcama ekleme: eşit ya da tutarla bölme, fiş fotoğrafı, ödeme yöntemi, kategori.
- Kim ödedi, payı ne kadar, bakiyesi ne; az sayıda transferle kim kime ne ödeyecek.
- İnternetsiz çalışma: kayıt cihazda bekler, bağlantı gelince gönderilir. İki kişi aynı kaydı değiştirirse kimsenin değişikliği sessizce ezilmez.
- Davet koduyla gruba katılma, değişiklik geçmişi, itiraz.
- Aylık bütçe ve kişi limiti, istatistik, PDF rapor, CSV.
- Açık ve karanlık tema (sistemin seçimine uyar), Türkçe ve İngilizce.
- Başkasının değişikliği sayfa yenilenmeden görünür.

Ayrıntılar: [docs/ozellikler.md](docs/ozellikler.md)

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
  API -. "grup değişti (SignalR)" .-> DATA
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
- **Harcamalar ay ay eşitlenir:** `GET /groups/{id}?byMonth=true` harcamaları değil her ayın kayıt sayısını ve içerik özetini verir; uygulama yalnız özeti değişen ayları `GET /groups/{id}/expenses?months=…` ile ister. Uzun geçmiş her değişiklikte baştan inmez, ama cihazda kayıtların hepsi bulunur: bakiye, istatistik, arama ve internetsiz kullanım eksik kayıtla hesap yapmaz. Harcamalar sekmesi listeyi 50'şer çizer.
- **Başkasının değişikliği anında görünür:** SignalR yalnız "grup değişti" der, uygulama değişen ayı her zamanki yoldan ister. Bağlantı kurulamazsa 15 saniyelik yoklama sürer ([ADR 0008](docs/adr/0008-anlik-haber.md)).

## Güvenlik

Grup verisine giden her adres üyelik denetiminden geçer; test, adres listesini uygulamadan okuyup hepsini oturumsuz ve yabancı kullanıcıyla dener. Web'de oturum HttpOnly çerezdedir, her cihazın oturumu uzaktan kapatılabilir. Önlemler ve bilinen eksikler: [docs/guvenlik.md](docs/guvenlik.md)

## Yayına alma

Kökteki `Dockerfile` siteyi ve API'yi tek imajda derler; `render.yaml` Render'da servisi kurar. Testler yeşil değilse yayın olmaz. Ortam değişkenleri, yedek ve geri yükleme, APK derleme: [docs/yayin.md](docs/yayin.md)

## Yol haritası

- Android uygulamasına bildirim (Firebase hesabı gerekir) ve Play Store yayını.
- Fiş okuma (OCR).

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
