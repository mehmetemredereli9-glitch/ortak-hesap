# API

Kök adres: `https://ortak-hesap.onrender.com/api`. Gövdeler JSON'dur, tutarlar **kuruş** cinsinden tam sayıdır, tarihler UTC'dir.

**Kimlik:** web'de `oh_token` çerezi (HttpOnly), telefonda `Authorization: Bearer <token>`.
**Hata biçimi:** `{ "error": "Türkçe açıklama", "code": "title_required", "args": [] }`. `code` değişmez, istemci çeviriyi ondan bulur; `args` metindeki değişen değerlerdir. 400 geçersiz istek, 401 oturum yok, 403 grubun üyesi değil, 404 yok, 409 çakışma, 429 çok fazla istek, 500 beklenmeyen hata (metinde günlükte aranacak kod vardır), 503 veritabanına ulaşılamıyor (aynı istek sonra yeniden gönderilebilir).
**Sürüm:** alanlar yalnız eklenir ([karar 0003](adr/0003-api-surumu.md)).

Bu listede olmayan bir uç nokta eklenirse test kırmızı olur (`SecurityTests.Belgede_her_uc_nokta_var`).

## Oturum istemeyen

| Uç nokta | Gövde | İş |
|---|---|---|
| `POST /auth/register` | `email, password, name, shared?` | Hesap açar, oturum başlatır |
| `POST /auth/login` | `email, password, shared?` | Oturum başlatır |
| `POST /auth/logout` | | Oturumu siler |
| `POST /auth/demo` | | 24 saatlik örnek hesap; IP başına günde 40 |
| `POST /auth/forgot` | `email` | Sıfırlama bağlantısı; hesabın varlığını söylemez |
| `POST /auth/verify` | `token` | E-postadaki bağlantıyla adresi doğrular |
| `POST /auth/reset` | `token, password` | Yeni şifre, eski oturumlar kapanır |
| `POST /client-errors` | `message, stack?, page?` | Uygulama hatası bildirimi, IP başına dakikada 5 |
| `GET /push/key` | | Bildirim için sunucunun açık anahtarı |
| `GET /health` | | Sunucu açık mı, yayındaki sürüm |
| `GET /health/ready` | | Veritabanına ulaşılıyor mu |
| `GET /health/metrics` | | İstek sayısı, p50/p95, son 3 saatin hataları; `history`: son 24 saat, onar dakikalık (`at, requests, errors, p50Ms, p95Ms`); `spread`: süre dağılımı; `routes`: en çok kullanılan 8 uç; `database`: sorgu sayısı ve süreleri; `process`: bellek, işlemci |
| `GET /health/mail` | | E-postalar ulaşıyor mu: `ok`, `pending`, `failed`, `off` |
| `GET /health/backup` | | Son yedeğin zamanı |

## Anlık haber

`/live`: SignalR (WebSocket), oturum ister. Sunucudan tek mesaj gelir: `changed(groupId)`. Veri taşımaz; gelince `GET /groups/{groupId}?byMonth=true&since=<tag>` ile bakılır. Bağlanmak zorunlu değildir, yoklama yeter.

## Hesap

| Uç nokta | Gövde | İş |
|---|---|---|
| `POST /auth/renew` | | Oturum süresini uzatır |
| `GET /me` | | Ad ve e-posta |
| `POST /me/password` | `current, new` | Şifre değiştirir |
| `POST /me/verify` | | Doğrulama e-postasını yeniden gönderir |
| `POST /me/email` | `email, password` | E-posta değiştirir |
| `POST /me/delete` | `password, removeName` | Hesabı siler |
| `GET /me/sessions` | | Açık cihazlar |
| `DELETE /me/sessions/{id}` | | Bir cihazı kapatır |
| `DELETE /me/sessions` | | Diğer bütün cihazları kapatır |
| `GET /me/push` | | Bu oturumun bildirim adresi |
| `POST /me/push` | `endpoint` | Bu oturuma bildirim açar |
| `DELETE /me/push` | | Bildirimi kapatır |

## Grup

`{groupId}` altındaki her uç nokta üyelik ister; değilse 403.

| Uç nokta | Gövde | İş |
|---|---|---|
| `GET /groups` | | Gruplarım |
| `POST /groups` | `name` | Grup kurar |
| `POST /groups/join/people` | `code` | Koddaki grubun hesapsız kişileri |
| `POST /groups/join` | `code, personId?` | Gruba katılır |
| `GET /groups/{groupId}` | `?byMonth=true&since=<tag>` (değişmediyse 204) | Grup, kişiler, harcamalar ya da ay özetleri |
| `PUT /groups/{groupId}` | `name` | Adını değiştirir |
| `PUT /groups/{groupId}/budget` | `amountCents` (null: kaldır) | Aylık bütçe |
| `POST /groups/{groupId}/invite` | `?renew=true` | Davet kodu |
| `POST /groups/{groupId}/leave` | `?deleteGroup=true` (son üye için şart; grup silinir) | Gruptan ayrılır |
| `GET /groups/{groupId}/activity` | `?before=&beforeId=&type=&userId=` (type: added, edited, deleted, other) | Geçmiş, sayfa sayfa; türe ve kişiye göre süzülür |
| `GET /groups/{groupId}/export.csv` | | CSV |
| `POST /groups/{groupId}/people` | `name` | Hesapsız kişi ekler |
| `PUT /groups/{groupId}/people/{id}` | `name` | Adını değiştirir |
| `DELETE /groups/{groupId}/people/{id}` | | Harcaması olmayan kişiyi siler |
| `PUT /groups/{groupId}/people/{id}/limit` | `amountCents` (null: kaldır) | Aylık pay limiti |
| `POST /groups/{groupId}/people/{id}/left` | `left` | Ayrıldı / döndü |
| `POST /groups/{groupId}/people/{id}/remove` | | Üyeyi çıkarır (yalnız kuran) |
| `POST /groups/{groupId}/people/{id}/claim` | | "Bu kişi benim" |
| `POST /groups/{groupId}/people/{id}/unlink` | | Kişiyi hesaptan ayırır |

## Harcama

| Uç nokta | Gövde | İş |
|---|---|---|
| `GET /groups/{groupId}/expenses` | `?months=2026-12,2026-11` | Ayların kayıtları |
| `POST /groups/{groupId}/expenses` | aşağıda | Ekler; aynı `id` ikinci kez kayıt açmaz |
| `PUT /groups/{groupId}/expenses/{id}` | aşağıda, `version` ile | Düzenler; kayıt değiştiyse 409 |
| `DELETE /groups/{groupId}/expenses/{id}` | `?version=3` | Siler; kayıt değiştiyse 409 |
| `GET /groups/{groupId}/expenses/{id}/receipt` | | Fiş |
| `PUT /groups/{groupId}/expenses/{id}/receipt` | dosya (en çok 5 MB) | Fiş yükler |
| `POST /groups/{groupId}/expenses/{id}/dispute` | `note` | İtiraz eder |
| `DELETE /groups/{groupId}/expenses/{id}/dispute` | | İtirazı kaldırır |

```json
{
  "id": "cihazda üretilen kimlik (isteğe bağlı)",
  "title": "Market", "amountCents": 30000,
  "payerId": "…", "participantIds": ["…", "…"],
  "shares": [10000, 20000],
  "kind": "expense", "method": "card", "category": "market",
  "date": "2026-12-22T10:00:00Z", "version": 3
}
```

`kind`: `expense`, `settlement` (tek alıcılı ödeme). `method`: `card`, `cash`, `transfer`. `category`: `market`, `food`, `bills`, `rent`, `transport`, `fun`, `other`. `shares` verilmezse eşit bölünür. Ödemede `confirmed: false`: aynı kişiler arasında 7 gün içinde aynı tutarda ödeme varsa 409; kullanıcı ayrı ödeme olduğunu onaylarsa `true` ile yeniden gönderilir. Alan yoksa yalnız 10 dakikaya bakılır.

Dövizli harcamada `amountCents` yine ₺ karşılığıdır; yanında `currency` (`USD`, `EUR`, `GBP`, `CHF`, `SEK`, `GEL`, `AZN`), `originalCents` ve `rateE4` (kur × 10.000) gönderilir. Sunucu `originalCents × rateE4 / 10.000` hesabını yarım kuruş yukarı yuvarlar, tutmazsa 400 verir. `currency: "TRY"` dövizi kaldırır; alan hiç gönderilmezse tutar aynıysa döviz bilgisi kalır, değiştiyse silinir. Bir yıldan eski `date` 400 alır.
