# Ortak Hesap

Ev arkadaşları ve arkadaş grupları için ortak gider bölüşme uygulaması. Harcamaları girin; uygulama kimin ne ödediğini, payına ne düştüğünü ve kimin kime ne kadar ödemesi gerektiğini gösterir. Android ve iOS (Expo / React Native, TypeScript).

## Özellikler (Faz 1)

- Kişi ekleme; harcamada geçen kişi silinemez.
- Harcama: açıklama, tutar, ödeyen, ödeme yöntemi (Kart / Nakit / Havale), kimler arasında eşit bölüneceği, fiş fotoğrafı (kamera veya galeri).
- **Grup özeti:** her kişi için ödedi / payı / bakiye.
- **Kişi detayı:** bakiyenin harcama harcama dökümü.
- **Harcama detayı:** kim ne kadar pay aldı, dahil olmayanlar, fiş.
- **Hesaplaşma:** en az transferle kim kime ne ödeyecek; "Ödendi" ile kapatılır.
- Veriler telefonda SQLite'ta durur, internet gerekmez.

## Çalıştırma

1. Telefona **Expo Go** uygulamasını kurun (Play Store / App Store).
2. Proje klasöründe:
   ```powershell
   npm install
   npx expo start
   ```
3. Çıkan QR kodu okutun: Android'de Expo Go ile, iPhone'da Kamera uygulamasıyla. Telefon ve bilgisayar aynı Wi-Fi ağında olmalı. Bağlanmazsa `npx expo start --tunnel` deneyin.

### Web (tarayıcıda)

`npx expo start` çalışırken bilgisayarda `http://localhost:8081` adresinden açılır. Aynı Wi-Fi'daki bir telefonda bilgisayarın yerel IP adresiyle açılır (ör. `http://192.168.1.x:8081`). Web sürümünde veri tarayıcının `localStorage`'ında durur.

iPhone'da tarayıcıdan kamera (fiş çekme) yalnız `https` ile açılır; `http://192.168...` adresinde siyah ekran gelir. Geçici bir https linki için:

```powershell
npx expo start --tunnel ngrok
```

Çıkan `https://...exp.direct` adresini telefonda açın. Link, komut çalıştığı sürece açıktır ve linki bilen herkes erişebilir; işiniz bitince kapatın.

## Test

```powershell
npm test          # hesap mantığı (node:test)
npm run typecheck # TypeScript
```

## Mimari

```
app/                 ekranlar (expo-router, dosya tabanlı)
  index.tsx          grup özeti, hesaplaşma, harcama listesi
  add.tsx            yeni harcama + fiş
  person/[id].tsx    kişi detayı
  expense/[id].tsx   harcama detayı
src/domain/settle.ts saf hesap mantığı: bölüşüm, bakiye, hesaplaşma (UI/DB'den bağımsız)
src/db.ts            SQLite şeması ve sorgular, fişlerin kalıcı klasöre kopyalanması (telefon)
src/db.web.ts        aynı fonksiyonlar, localStorage ile (web)
src/useData.ts       ekran öne gelince veriyi yeniden okuyan hook
src/ui.tsx           ortak bileşenler ve stiller
```

Tasarım kararları:

- **Tutarlar kuruş cinsinden tam sayı.** Ondalık hata olmaz. 100 ₺ üç kişiye 33,34 + 33,33 + 33,33 olarak bölünür; artan kuruş kişi listesindeki sırayla dağıtılır.
- **Bakiye saklanmaz, her seferinde harcamalardan hesaplanır.** Bu yüzden ekranlar arasında tutarsızlık çıkmaz.
- **"Ödendi" bir ödeme kaydıdır** (`kind = 'settlement'`). Borçlu ödeyen, alacaklı tek katılımcı olur; bakiyeyi kapatır ama "ödedi / payı" toplamlarını şişirmez.
- **Hesaplaşma açgözlü eşleştirmeyle yapılır:** en çok borçlu en çok alacaklıya öder, en fazla n−1 transfer çıkar. Her zaman en az transfer sayısını garanti etmez, ama küçük gruplarda pratikte yeterlidir.

## Yol haritası

- **Faz 2:** ASP.NET Core API + PostgreSQL, giriş, birden çok grup, davet linki, offline-first senkron, grup onayı ve itiraz, değişiklik geçmişi.
- **Faz 3:** fiş OCR (tutar karşılaştırma, kalem kalem bölme), realtime, bildirimler, karanlık mod, TR/EN, Play Store yayını.
