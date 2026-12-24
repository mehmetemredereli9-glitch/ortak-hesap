# Mimari

Döndürülebilir 3B görünüm ve oynatılabilir senaryolar: [mimari-3b.html](mimari-3b.html) (indirip tarayıcıda açın).

## Genel görünüm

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

## Sunucu klasörleri

| Klasör | İş |
|---|---|
| `Startup/` | İstek sınırları, web dosyaları, hata yakalama ve ölçüm |
| `Auth/` | Kayıt, giriş, oturum, şifre, deneme yanılma koruması |
| `Groups/` | Grup, kişi, davet, bütçe, geçmiş |
| `Expenses/` | Harcama, fiş, CSV |
| `Live.cs` | Anlık haber (SignalR) |
| `Demo/` | Ziyaretçiye özel örnek hesap |
| `Contracts.cs`, `Data.cs` | İstek gövdeleri; tablolar |

Uç nokta dosyaları HTTP'yi, `*Service` ve `ExpenseCommands` sınıfları iş kurallarını taşır (yetki, doğrulama, kilit). Servisler HTTP bilmez: `Result` döner, durum koduna `Common.Http` çevirir. Bir test, servis imzalarına ASP.NET tipi girerse kırılır.

## İnternetsiz kayıt

```mermaid
sequenceDiagram
  participant K as Kullanıcı
  participant C as Cihaz
  participant S as Sunucu
  K->>C: Harcama ekle (internet yok)
  C->>C: Kimliği üret, kuyruğa yaz
  C-->>K: Listede "gönderilmedi"
  Note over C: Uygulama kapanıp açılsa da kuyruk durur
  C->>S: Bağlantı gelince aynı kimlikle gönder
  S-->>C: Kaydedildi (cevap yolda kaybolsa da)
  C->>S: Yeniden gönderirse
  S-->>C: Aynı kayıt, ikinci kez açılmaz
  C->>S: Eski sürümle düzenleme
  S-->>C: 409: kayıt bu arada değişti
  C-->>K: "Gönderilemeyenler" listesinde düzelt, "Benimki kalsın" ya da vazgeç
```

Kuyruk bir kaydı gönderirken cevaba göre şunu yapar:

```mermaid
flowchart TD
  Q[("Cihazdaki kuyruk")] --> T{"Zamanı geldi mi?"}
  T -- "hayır" --> Q
  T -- "evet" --> G["Sırayla gönder"]
  G --> R{"Cevap"}
  R -- "2xx" --> OK["Kuyruktan çıkar"]
  R -- "ağ yok, 401, 408, 429" --> D["Turu durdur, hepsi kalsın"] --> Q
  R -- "5xx" --> S{"8. hata mı?"}
  S -- "hayır: 1, 2, 4… en çok 60 dk bekle" --> Q
  S -- "evet" --> F["Gönderilemeyenler"]
  R -- "4xx" --> F
  F -- "Düzelt, Yeniden dene ya da onayla" --> Q
  F -- "Vazgeç" --> X["Sil"]
```

Reddedilen silme listede tutulmaz: nedeni söylenir ve kayıt yerinde kalır. Silinecek kayıt sunucuda zaten yoksa (404) iş bitmiş sayılır.

### İnternetsizken başkası değişiklik yaparsa

Ayşe internetsizken harcama ekler, Bora o sırada başka cihazdan işlem yapar. Ayşe'nin interneti gelince:

| Bora ne yaptı | Sonuç |
|---|---|
| Başka bir ödeme ekledi, düzeltti ya da sildi | İkisi de geçerli. Bakiye saklanmaz, bütün kayıtlardan hesaplanır; geliş sırası sonucu değiştirmez |
| Ayşe'nin de düzenlediği kaydı düzenledi | İlk kaydeden kazanır. Ayşe'ninki 409 alır, "Gönderilemeyenler"e düşer |
| Ayşe'nin sildiği kaydı düzeltti | Kayıt silinmez, Ayşe'ye söylenir |
| Ayşe'nin düzenlediği kaydı sildi | Kayıt geri gelmez, Ayşe'nin düzenlemesi "Gönderilemeyenler"e düşer |
| Aynı ödemeyi o da girdi | Ayşe'ye "zaten kaydedilmiş olabilir" diye sorulur; ayrı ödemeyse onaylar |
| Harcamadaki kişiyi sildi ya da başka kişiyle birleştirdi | Harcama reddedilir, "Gönderilemeyenler"de kişi yeniden seçilir |

Testleri: `RulesTests`, `ApiTests` ve `e2e/app.spec.ts`.

## Başkasının değişikliği

```mermaid
sequenceDiagram
  participant A as Ayşe'nin cihazı
  participant S as Sunucu
  participant B as Bora'nın cihazı
  B->>S: Harcama ekle
  S->>S: Grup kilidi, kaydet
  S-->>B: Kaydedildi
  S->>S: Bağlı cihazlardan kim hâlâ üye?
  S-->>A: "Bu grup değişti" (veri yok)
  A->>S: Ay özetlerini iste
  S-->>A: Yalnız değişen ay
  Note over A,S: Bağlantı yoksa 15 saniyede bir sorulur
```

Neden böyle: [ADR 0008](adr/0008-anlik-haber.md).

## Veritabanı

```mermaid
erDiagram
  User ||--o{ Session : "açar"
  Session ||--o| PushSubscription : "bildirim adresi"
  ErrorLog { guid Id PK
    string Source "server | client"
    string Code }
  User ||--o{ LoginTry : "hatalı giriş"
  User ||--o{ DailyWrite : "günlük istek sayısı"
  User ||--o{ GroupMember : "üyelik"
  Group ||--o{ GroupMember : ""
  Group ||--o{ Person : "isimler"
  User |o--o{ Person : "bağlı hesap"
  Group ||--o{ Expense : ""
  Person ||--o{ Expense : "öder"
  Expense ||--|{ ExpenseParticipant : "paylar"
  Person ||--o{ ExpenseParticipant : ""
  Group ||--o{ InviteCode : ""
  Group ||--o{ Activity : "geçmiş"
  User ||--o{ Activity : "yapan"

  User { guid Id PK
    string Email UK
    string PasswordHash
    datetime TokensValidAfter }
  Group { guid Id PK
    string Name
    long BudgetCents "null: bütçe yok" }
  Person { guid Id PK
    guid GroupId FK
    guid UserId FK "null: hesapsız kişi"
    string Name
    long LimitCents "null: limit yok" }
  Expense { guid Id PK "cihaz üretebilir"
    guid GroupId FK
    guid PayerId FK
    long AmountCents "kuruş"
    string Kind "expense | settlement"
    datetime Date
    int Version "eşzamanlı düzenleme" }
  ExpenseParticipant { guid ExpenseId PK
    guid PersonId PK
    int Pos "artan kuruşun sırası"
    long ShareCents "null: eşit bölüşüm" }
  Session { guid Id PK
    guid UserId FK }
  PushSubscription { guid SessionId PK
    string Endpoint }
  Activity { guid Id PK
    guid GroupId FK
    guid UserId FK
    string Kind
    datetime At }
```

## Tasarım kararları

- **Tutarlar kuruş cinsinden tam sayı.** Ondalık hata olmaz. 100 ₺ üç kişiye 33,34 + 33,33 + 33,33 olarak bölünür; artan kuruş kişi listesindeki sırayla dağıtılır.
- **Döviz yalnız girişte vardır.** Harcama başka parayla girilirse o paradaki tutar ve kur (10.000 ile çarpılmış tam sayı) saklanır, `amountCents` her zaman ₺ karşılığıdır; yarım kuruş yukarı yuvarlanır. Sunucu çevrimi yeniden yapar, tutmazsa kaydı almaz. Bakiye hesabı ve eski uygulama dövizi hiç görmez. Eski uygulama böyle bir kaydın tutarını değiştirirse döviz bilgisi silinir, değiştirmezse kalır.
- **Bakiye saklanmaz, her seferinde harcamalardan hesaplanır.** Bu yüzden ekranlar arasında tutarsızlık çıkmaz.
- **"Ödendi" bir ödeme kaydıdır** (`kind = 'settlement'`). Borçlu ödeyen, alacaklı tek katılımcı olur; bakiyeyi kapatır ama "ödedi / payı" toplamlarını şişirmez.
- **Hesaplaşma açgözlü eşleştirmeyle yapılır:** en çok borçlu en çok alacaklıya öder, en fazla n−1 transfer çıkar. Her zaman en az transfer sayısını garanti etmez, ama küçük gruplarda pratikte yeterlidir.
- **Yetki sunucuda:** `/groups/{id}` altındaki her uç nokta kullanıcının o grubun üyesi olduğunu kontrol eder, değilse 403. Ödeyen ve katılımcıların aynı grubun kişileri olduğu da sunucuda doğrulanır.
- **Kişi ≠ kullanıcı:** grupta kayıtlı olmayan arkadaşlar isim olarak eklenebilir; gruba katılan kullanıcı için kendiliğinden bir kişi açılır. Grup üyesinin kişisi ve harcamada geçen kişi silinemez.
- **Davet kodu** 10 haneli, rastgele (`RandomNumberGenerator`, ~50 bit), 7 gün geçerli. "Kodu yenile" eskisini hemen iptal eder.
- **Harcamalar ay ay eşitlenir:** `GET /groups/{id}?byMonth=true` harcamaları değil her ayın kayıt sayısını ve içerik özetini verir; uygulama yalnız özeti değişen ayları `GET /groups/{id}/expenses?months=…` ile ister. Uzun geçmiş her değişiklikte baştan inmez, ama cihazda kayıtların hepsi bulunur: bakiye, istatistik, arama ve internetsiz kullanım eksik kayıtla hesap yapmaz. Harcamalar sekmesi listeyi 50'şer çizer.
- **Başkasının değişikliği anında görünür:** SignalR yalnız "grup değişti" der, uygulama değişen ayı her zamanki yoldan ister. Bağlantı kurulamazsa 15 saniyelik yoklama sürer ([ADR 0008](adr/0008-anlik-haber.md)).
