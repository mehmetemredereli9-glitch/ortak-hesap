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
| `Demo/` | Ziyaretçiye özel örnek hesap |
| `Contracts.cs`, `Data.cs` | İstek gövdeleri; tablolar |

Uç nokta dosyaları HTTP'yi, `*Service` ve `ExpenseCommands` sınıfları iş kurallarını taşır (yetki, doğrulama, kilit).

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
  C-->>K: "Gönderilemeyenler" listesinde düzelt ya da vazgeç
```

## Veritabanı

```mermaid
erDiagram
  User ||--o{ Session : "açar"
  Session ||--o| PushSubscription : "bildirim adresi"
  ErrorLog { guid Id PK
    string Source "server | client"
    string Code }
  User ||--o{ LoginTry : "hatalı giriş"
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
