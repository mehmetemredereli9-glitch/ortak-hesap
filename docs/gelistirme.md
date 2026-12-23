# Geliştirme

Önce API, sonra uygulama çalışmalı.

## API (bilgisayarda)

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

Telefona kurulan uygulama için proje kökünde `.env.local` dosyası açıp bilgisayarın yerel IP'sini yazın, sonra `npx expo start`'ı yeniden başlatın:

```
EXPO_PUBLIC_API_URL=http://192.168.1.x:5200
```

## Demo girişi

Giriş ekranında **"Demo olarak dene"** düğmesi var: kayıt olmadan, örnek harcamaları olan "Demo Ev" grubuyla uygulamayı açar. Her tıklama ziyaretçiye özel yeni bir hesap açar, kimse başkasının demosunu görmez; 24 saati geçen demolar silinir (`Demo.cs`). `Demo:Enabled` ile açılıp kapanır. Demo hesabıyla davet koduyla gruba katılınamaz.

## Uygulama

```powershell
npm install
npx expo start
```

Tarayıcıda `http://localhost:8081` açılır. Android için emülatör açıkken `a` tuşuna basın ya da APK derleyin ([yayin.md](yayin.md)).

## Web (tarayıcıda)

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

## Abonelik ve servisler

Uygulama ücretsizdir: ücretli abonelik, reklam ya da uygulama içi satın alma yoktur. Yayındaki sürüm şu servislerin ücretsiz planlarıyla çalışır:

| Servis | İş | Plan | Bilinmesi gereken |
|---|---|---|---|
| [Render](https://render.com) | Site ve API | Ücretsiz | 15 dakika boş kalınca uyur; `KeepAwake.cs` uyanık tutar |
| [Neon](https://neon.tech) | PostgreSQL | Ücretsiz | Yalnız son 6 saate dönülebilir; günlük yedek bu yüzden var |
| [Brevo](https://www.brevo.com) | Şifre sıfırlama e-postası | Ücretsiz | İsteğe bağlı; anahtar verilmezse yalnız bu özellik çalışmaz |
| [GitHub Actions](https://github.com/features/actions) | Testler ve izleme | Ücretsiz kota | Testler yeşil değilse yayın olmaz |

Kendi kopyanızı kurarken bu hesapları siz açarsınız; planların güncel sınırları servislerin kendi sayfalarındadır.
