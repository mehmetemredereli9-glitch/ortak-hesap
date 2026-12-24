# Ortak Hesap

[English](README.md) · **Türkçe**

[![CI](https://github.com/mehmetemredereli9-glitch/ortak-hesap/actions/workflows/ci.yml/badge.svg)](https://github.com/mehmetemredereli9-glitch/ortak-hesap/actions/workflows/ci.yml)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-0f766e)](LICENSE)

**Ev arkadaşları ve arkadaş grupları için ortak gider uygulaması.** Harcamayı girin; kimin kime ne kadar ödeyeceğini uygulama hesaplasın. İnternet yokken de çalışır, iki kişi aynı kaydı değiştirirse karar kullanıcıya sorulur.

### ▶ Canlı demo: [ortak-hesap.onrender.com](https://ortak-hesap.onrender.com)

"Demo olarak dene"ye basın, kayıt gerekmez. Ne deneyeceğinizi bilmiyorsanız: [iki dakikalık tur](#iki-dakikalık-tur).

| Ana ekran | Analiz paneli | Pay çubukları | Eşitleme |
|---|---|---|---|
| <img src="docs/ekran-ana.png" width="210" alt="Net bakiye, bütçe ve kişi bakiyeleri"> | <img src="docs/ekran-istatistik.png" width="210" alt="Aylık toplam, eğri ve kategoriler"> | <img src="docs/ekran-bolusme.png" width="210" alt="Sürüklenen kişi başı pay çubukları"> | <img src="docs/ekran-esitleme.png" width="210" alt="İnternetsiz bekleyen kayıtlar"> |
| **Denetim kaydı** | **Gözlem panosu** | **Karanlık tema** | **İngilizce** |
| <img src="docs/ekran-gecmis.png" width="210" alt="Kim neyi değiştirdi, önceki ve yeni değer"> | <img src="docs/ekran-durum.png" width="210" alt="Yanıt süreleri ve hata payı"> | <img src="docs/ekran-karanlik.png" width="210" alt="Analiz panelinin karanlık teması"> | <img src="docs/ekran-ingilizce.png" width="210" alt="Analiz panelinin İngilizce hâli"> |

**Teknolojiler**

| | |
|---|---|
| İstemci | Expo SDK 58, React Native, TypeScript: web ve Android tek koddan |
| Sunucu | .NET 10, ASP.NET Core minimal API, EF Core, SignalR |
| Veri | PostgreSQL (yayında), SQLite (geliştirmede) |
| Test | xUnit, node:test, Playwright (Chromium ve WebKit), axe (WCAG 2.1 AA) |
| İşletim | Docker, GitHub Actions, Render, Neon, OpenTelemetry |

**Belgeler:** [mimari](#mimari) · [ER diyagramı](docs/mimari.md#veritabanı) · [API](docs/api.md) · [güvenlik](docs/guvenlik.md) · [test raporu](docs/test-raporu.md) · [performans raporu](docs/performans.md) · [teknik kararlar](docs/adr/README.md) · [işletim](docs/isletim.md) · [sürüm notları](CHANGELOG.md) · [bilinen sınırlamalar](docs/sinirlamalar.md) · [açık işler](docs/yol-haritasi.md)

## Öne çıkanlar

- **Veri bütünlüğü.** Tutarlar kuruş cinsinden tam sayıdır. Aynı kayda aynı anda gelen iki istek grup kilidiyle sıraya girer, eski sürümle gelen değişiklik 409 alır. Yarışlar PostgreSQL üzerinde, hangi isteğin önce okuduğu denetlenerek [test edilir](api/OrtakHesap.Api.Tests/RaceTests.cs).
- **Tekrar güvenliği.** Kaydın kimliği cihazda üretilir; cevabı yolda kaybolan istek yeniden gönderilince ikinci kayıt açılmaz.
- **Çevrimdışı öncelik.** Ekleme, düzenleme ve silme kuyruğa girer, bağlantı gelince sırayla gider. Çakışmada iki hâl yan yana gösterilir.
- **Yetki.** Test, adres listesini uygulamadan okur ve her grup ucunu oturumsuz ve yabancı kullanıcıyla dener.
- **Gözlem.** İstek ve sorgu süreleri, hata payı ve en çok kullanılan uçlar uygulamadaki [durum sayfasında](https://ortak-hesap.onrender.com/status).

## Özellikler

- Harcama ekleme: eşit ya da tutarla bölme, fiş fotoğrafı, ödeme yöntemi, kategori.
- Kim ödedi, payı ne kadar, bakiyesi ne; az sayıda transferle kim kime ne ödeyecek.
- İnternetsiz çalışma: kayıt cihazda bekler, bağlantı gelince gönderilir. İki kişi aynı kaydı değiştirirse iki hâl yan yana gösterilir.
- Davet koduyla gruba katılma, değişiklik geçmişi, itiraz.
- Aylık bütçe ve kişi limiti, istatistik, PDF rapor, CSV.
- Açık ve karanlık tema (sistemin seçimine uyar), Türkçe ve İngilizce.
- Başkasının değişikliği sayfa yenilenmeden görünür.

Ayrıntılar: [docs/ozellikler.md](docs/ozellikler.md)

## İki dakikalık tur

1. **Demo olarak dene.** Üç kişilik "Demo Ev" grubu altı aylık harcamayla açılır; hesap size özeldir, en erken 24 saat sonra silinir.
2. **İstatistik.** Eğride başka bir aya dokunun: toplam, kategoriler ve kişi payları o aya döner.
3. **Harcama ekle → Tutarla.** Birinin çubuğunu sürükleyin; fark diğerlerine dağılır, toplam değişmez.
4. **İnterneti kapatıp bir harcama ekleyin.** Ana ekrandaki uyarıdan eşitleme ekranını açın, interneti açınca listenin boşaldığını görün.
5. **Elektrik faturası.** Bora itiraz etmiş; notu okuyup itirazı kaldırın.
6. **Değişiklik geçmişi → Düzenleme.** Market tutarının önceki ve yeni değeri yan yana durur.
7. **Ödendi.** Önerilen ödemeleri kaydedin, bakiyelerin kapandığını görün.

## Durum

Canlıda çalışan küçük bir ürün. Site gerçek bir Android telefonda (Redmi Note 13 Pro, Chrome) ve iPhone'da denendi. Android uygulaması yalnız emülatörde denendi, mağazada değildir; iOS uygulaması derlenmedi. Proje içinde yapılan güvenlik denetiminde (OWASP ASVS ve API Top 10, yerel kopyaya saldırı denemeleriyle) kritik ya da yüksek açık çıkmadı; bulgular [yazıldı ve düzeltildi](docs/guvenlik.md). Ayrıntı: [bilinen sınırlamalar](docs/sinirlamalar.md).

<details><summary>Gerçek telefondan görüntüler ve kısa video</summary>

<img src="docs/telefon-denemesi.png" width="720" alt="Redmi Note 13 Pro'da ana ekran, internetsiz kayıt uyarısı, istatistik ve harcama geçmişi">

İnternetsiz kayıt dahil video (önceki sürümün görünümüyle): [docs/tanitim.webm](docs/tanitim.webm)

</details>

## Çalıştırma

### Tek komutla (Docker)

```powershell
docker compose up --build
```

Site, API ve PostgreSQL birlikte açılır: `http://localhost:8080`. Veri kalıcıdır; sıfırlamak için `docker compose down -v`.

### Geliştirirken

.NET 10 SDK ve Node gerekir. Adımlar, telefondan açma ve test komutları: [docs/gelistirme.md](docs/gelistirme.md)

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
  API -. "istek ve sorgu izleri, isteğe bağlı" .-> OTEL["OpenTelemetry<br/>toplayıcısı"]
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

Kısa gerekçeler [mimari belgesinde](docs/mimari.md#tasarım-kararları), ayrıntılı olanlar [karar kayıtlarında](docs/adr/README.md).

## Güvenlik

Grup verisine giden her adres üyelik denetiminden geçer; test, adres listesini uygulamadan okuyup hepsini oturumsuz ve yabancı kullanıcıyla dener. Web'de oturum HttpOnly çerezdedir, her cihazın oturumu uzaktan kapatılabilir. Önlemler ve bilinen eksikler: [docs/guvenlik.md](docs/guvenlik.md)

## Yayına alma

Kökteki `Dockerfile` siteyi ve API'yi tek imajda derler; `render.yaml` Render'da servisi kurar. Testler yeşil değilse yayın olmaz. Ortam değişkenleri, yedek ve geri yükleme, APK derleme: [docs/yayin.md](docs/yayin.md)

## Lisans

[MIT](LICENSE) © 2026 Mehmet Emre Dereli. Kodu kullanabilir, değiştirebilir ve dağıtabilirsiniz; telif ve lisans metni korunmalıdır. Proje Expo'nun MIT lisanslı başlangıç şablonundan başladı, onun telif satırı da lisans dosyasındadır.
