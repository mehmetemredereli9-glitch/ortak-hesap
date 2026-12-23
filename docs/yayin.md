# Yayına alma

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
| `Demo__PerIpPerDay` | Bir IP adresinden günde açılabilecek demo sayısı (varsayılan 40). |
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

Migration yazarken:

- Yalnız ekleyin: yeni tablo, boş olabilen ya da varsayılanı olan sütun. Eski sürüme dönülürse eski kod yeni şemayla çalışmalıdır ([isletim.md](isletim.md)).
- Sütun silme ya da ad değiştirme iki yayına bölünür: önce kod o sütunu kullanmayı bırakır, sonraki yayında sütun silinir.
- Veri silen migration'dan önce elle yedek alın.
- Migration üretilmesi unutulursa sunucu açılmaz: EF, modelle şema arasındaki farkı görünce durur. CI bunu yayından önce yakalar.
